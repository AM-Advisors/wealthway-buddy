import { Component, type ErrorInfo, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { reportLovableError } from "@/lib/lovable-error-reporting";
import { markCrashInReplay } from "@/components/session-recorder";

type RecoveryBoundaryProps = {
  children: ReactNode;
  label: string;
  resetKey?: string;
  variant?: "page" | "quiet";
  fallback?: ReactNode;
};

type RecoveryBoundaryState = { failed: boolean };

/** Keep a failed panel or page from replacing the whole signed-in portal. */
export class RecoveryBoundary extends Component<RecoveryBoundaryProps, RecoveryBoundaryState> {
  override state: RecoveryBoundaryState = { failed: false };

  static getDerivedStateFromError(): RecoveryBoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, _info: ErrorInfo) {
    reportLovableError(error, { boundary: "portal_recovery", area: this.props.label });
    markCrashInReplay(this.props.variant === "quiet" ? "section_error" : "crash_screen", this.props.label);
  }

  override componentDidUpdate(previous: RecoveryBoundaryProps) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  retry = () => this.setState({ failed: false });

  override render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.variant === "quiet") return this.props.fallback ?? null;

    return (
      <div className="mx-auto flex min-h-[50vh] w-full max-w-xl items-center px-4 py-10">
        <section role="alert" className="w-full rounded-xl border bg-card p-6 text-card-foreground shadow-sm">
          <h1 className="font-heading text-2xl text-primary">This section needs another try</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            You're still signed in. Retry this section, or use the menu to continue with something else.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button onClick={this.retry}>Try again</Button>
            <Button asChild variant="outline"><Link to="/home">Go home</Link></Button>
          </div>
        </section>
      </div>
    );
  }
}
