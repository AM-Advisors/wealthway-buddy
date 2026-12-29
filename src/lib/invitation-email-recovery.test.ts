import { describe, expect, it, vi } from "vitest";
import { recoverInvitationWith, invitationReferenceHash } from "./invitation-email-recovery.server";

const reference = "1234567890abcdef1234567890abcdef";
const invitation = { id: "saved-invitation", token: "abcdef1234567890abcdef1234567890", email: "recorded@example.invalid", status: "accepted" };
function dependencies(state = "send") {
  return {
    prepare: vi.fn().mockResolvedValue({ state, invitation, onboardingId: "saved-investment" }),
    current: vi.fn().mockResolvedValue(invitation),
    send: vi.fn().mockResolvedValue(true),
    finish: vi.fn().mockResolvedValue(true),
  };
}
describe("expired invitation recovery", () => {
  it("sends to the saved recipient and returns only a status, never a token or investor details", async () => {
    const deps = dependencies();
    expect(await recoverInvitationWith(reference, "exact-fund", deps)).toEqual({ state: "sent" });
    expect(deps.prepare).toHaveBeenCalledWith(invitationReferenceHash(reference), expect.any(String), expect.any(String), "exact-fund");
    expect(deps.send).toHaveBeenCalledWith(invitation, "saved-investment", `invitation-recovery:${invitation.id}:${invitationReferenceHash(invitation.token)}`);
  });
  it("does not look up or email a malformed reference", async () => {
    const deps = dependencies();
    expect(await recoverInvitationWith("bad", null, deps)).toEqual({ state: "unavailable" });
    expect(deps.prepare).not.toHaveBeenCalled();
    expect(deps.send).not.toHaveBeenCalled();
  });
  it.each(["active", "sent", "pending", "unavailable"])("does not send again for %s", async (state) => {
    const deps = dependencies(state);
    expect(await recoverInvitationWith(reference, null, deps)).toEqual({ state });
    expect(deps.send).not.toHaveBeenCalled();
  });
  it.each(["revoked", "disabled", "declined", "cancelled"])("refuses a link changed to %s before sending", async (status) => {
    const deps = dependencies(); deps.current.mockResolvedValue({ ...invitation, status });
    expect(await recoverInvitationWith(reference, null, deps)).toEqual({ state: "unavailable" });
    expect(deps.send).not.toHaveBeenCalled();
  });
  it.each([ { email: "different@example.invalid" }, { token: "replaced" } ])("does not send after a recipient/token change", async (change) => {
    const deps = dependencies(); deps.current.mockResolvedValue({ ...invitation, ...change });
    expect(await recoverInvitationWith(reference, null, deps)).toEqual({ state: "unavailable" });
    expect(deps.send).not.toHaveBeenCalled();
  });
  it("releases a failed send for retry and never claims success", async () => {
    const deps = dependencies(); deps.send.mockRejectedValue(new Error("email refused"));
    expect(await recoverInvitationWith(reference, null, deps)).toEqual({ state: "failed" });
    expect(deps.finish).toHaveBeenLastCalledWith(invitation.id, expect.any(String), invitationReferenceHash(invitation.token), false);
    deps.send.mockResolvedValue(true);
    expect(await recoverInvitationWith(reference, null, deps)).toEqual({ state: "sent" });
    expect(deps.send.mock.calls[0]?.[2]).toBe(deps.send.mock.calls[1]?.[2]);
  });
  it("does not claim success when the completion record failed", async () => {
    const deps = dependencies(); deps.finish.mockResolvedValue(false);
    expect(await recoverInvitationWith(reference, null, deps)).toEqual({ state: "failed" });
  });
});
