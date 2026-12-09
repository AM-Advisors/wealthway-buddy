import { Body, Button, Container, Head, Heading, Html, Preview, Text } from "@react-email/components";
import type { TemplateEntry } from "./registry";

interface Props { fundName?: string; amountDue?: string; dueDate?: string; portalUrl?: string; managerNotice?: boolean; sentCount?: number; attentionCount?: number }

function CapitalCallNotice({ fundName = "Your fund", amountDue, dueDate, portalUrl = "https://app.harmonious.co", managerNotice = false, sentCount = 0, attentionCount = 0 }: Props) {
  return (
    <Html lang="en"><Head /><Preview>{fundName}: capital call notice{amountDue ? `, ${amountDue} due` : ""}</Preview>
      <Body style={{ backgroundColor: "#ffffff", fontFamily: "Poppins, Arial, sans-serif", color: "#221F20" }}>
        <Container style={{ maxWidth: "560px", padding: "32px" }}>
          <Heading style={{ color: "#142647", fontFamily: "Rubik, Arial, sans-serif", fontSize: "22px" }}>Harmonious</Heading>
          <Heading style={{ fontSize: "20px" }}>{fundName}: capital call notice</Heading>
          <Text style={{ fontSize: "16px" }}>{fundName} has issued a capital call.{!managerNotice && amountDue ? ` Your total due is ${amountDue}` : ""}{dueDate ? `, due by ${dueDate}` : ""}.</Text>
          {managerNotice ? (
            <Text style={{ fontSize: "16px" }}>Investor notice emails accepted for sending: {sentCount}.{attentionCount ? ` Notices needing attention: ${attentionCount}.` : ""} Review the call in your fund workspace. This email does not approve a call or move money.</Text>
          ) : (
            <Text style={{ fontSize: "16px" }}>Your capital call notice, with the fund's wire instructions, is attached as a PDF. You can also view it in the portal.</Text>
          )}
          <Button href={portalUrl} style={{ backgroundColor: "#142647", color: "#ffffff", padding: "12px 20px", borderRadius: "6px" }}>View capital call</Button>
          {!managerNotice && <Text style={{ fontSize: "13px", color: "#555555", marginTop: "24px" }}>Before you send money, confirm the wire instructions match what the portal shows. If anything differs, do not send and contact us.</Text>}
        </Container>
      </Body>
    </Html>
  );
}

export const template = {
  component: CapitalCallNotice,
  subject: (d: Record<string, any>) => `${d["fundName"] ?? "Your fund"}: capital call notice`,
  displayName: "Capital call notice (investor)",
  previewData: { fundName: "Example Fund", amountDue: "$25,000.00", dueDate: "January 15, 2027" },
} satisfies TemplateEntry;
