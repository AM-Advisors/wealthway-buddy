import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import type { TemplateEntry } from "./registry";

interface Props {
  recipientName?: string;
  fundName?: string;
  /** For example "Financial statements and general ledger". */
  what?: string;
  periodLabel?: string;
  note?: string;
  ctaUrl?: string;
  ctaLabel?: string;
  /** One-time code for a private link. When set, the email is the code email. */
  code?: string;
  footnote?: string;
}

/** Tells a person that a fund's financial copy is ready. Never carries figures. */
function FinancialShare({
  recipientName = "there",
  fundName = "your fund",
  what = "Financial statements",
  periodLabel = "",
  note,
  ctaUrl,
  ctaLabel = "Open",
  code,
  footnote,
}: Props) {
  const title = code ? `Your code for ${fundName}` : `${what} from ${fundName}`;
  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>{title}</Preview>
      <Body
        style={{
          backgroundColor: "#ffffff",
          fontFamily: "Poppins, Helvetica, Arial, sans-serif",
          margin: 0,
          padding: "24px 0",
        }}
      >
        <Container
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e6ecf3",
            borderTop: "4px solid #5DC6D1",
            margin: "0 auto",
            maxWidth: "560px",
            padding: "40px",
          }}
        >
          <Section style={{ marginBottom: "24px" }}>
            <Img
              src="https://onboard.harmonious.co/__l5e/assets-v1/97373cb0-919a-4bb4-8395-b0b009111209/logo-navy.png"
              alt="Harmonious"
              height={28}
              style={{ display: "block", height: "28px", width: "auto" }}
            />
          </Section>
          <Heading
            as="h1"
            style={{
              color: "#142647",
              fontFamily: "Rubik, Poppins, Helvetica, Arial, sans-serif",
              fontSize: "20px",
              fontWeight: 700,
              margin: "0 0 16px",
            }}
          >
            {title}
          </Heading>
          {code ? (
            <>
              <Text style={text}>
                Hi {recipientName}, enter this code to open the {what.toLowerCase()} shared with
                you.
              </Text>
              <Section
                style={{
                  backgroundColor: "#f8fbfd",
                  border: "1px solid #e6ecf3",
                  padding: "16px 20px",
                  textAlign: "center" as const,
                }}
              >
                <Text
                  style={{
                    color: "#142647",
                    fontSize: "28px",
                    fontWeight: 700,
                    letterSpacing: "0.3em",
                    margin: 0,
                  }}
                >
                  {code}
                </Text>
              </Section>
              <Text style={{ ...muted, marginTop: "12px" }}>
                The code works for 10 minutes. If you did not ask for it, you can ignore this email.
              </Text>
            </>
          ) : (
            <>
              <Text style={text}>
                Hi {recipientName}, {fundName} has shared its {what.toLowerCase()}
                {periodLabel ? ` for ${periodLabel}` : ""} with you.
              </Text>
              {note ? (
                <Section
                  style={{
                    backgroundColor: "#f8fbfd",
                    border: "1px solid #e6ecf3",
                    padding: "16px 20px",
                    margin: "0 0 16px",
                  }}
                >
                  <Text style={{ ...text, margin: 0 }}>{note}</Text>
                </Section>
              ) : null}
              {ctaUrl ? (
                <Text style={{ margin: "8px 0 0" }}>
                  <Link
                    href={ctaUrl}
                    style={{
                      backgroundColor: "#142647",
                      color: "#ffffff",
                      display: "inline-block",
                      fontSize: "15px",
                      fontWeight: 600,
                      padding: "12px 22px",
                      textDecoration: "none",
                    }}
                  >
                    {ctaLabel}
                  </Link>
                </Text>
              ) : null}
              {footnote ? <Text style={{ ...muted, marginTop: "12px" }}>{footnote}</Text> : null}
            </>
          )}
          <Hr style={{ borderColor: "#e6ecf3", margin: "32px 0 16px" }} />
          <Text style={muted}>Harmonious · Questions? Email support@harmonious.co.</Text>
        </Container>
      </Body>
    </Html>
  );
}

const text = { color: "#221F20", fontSize: "15px", lineHeight: "24px", margin: "0 0 16px" };
const muted = { color: "#6b7a90", fontSize: "12px", lineHeight: "18px", margin: 0 };

export const template = {
  component: FinancialShare,
  subject: (d: Record<string, any>) =>
    d?.["code"]
      ? `Your code for ${d?.["fundName"] ?? "the shared financials"}`
      : `${d?.["what"] ?? "Financial statements"} from ${d?.["fundName"] ?? "your fund"}`,
  displayName: "Shared financials",
  previewData: {
    recipientName: "Thomas",
    fundName: "Fablewood Ventures I LP",
    what: "Financial statements",
    periodLabel: "Jan 1, 2026 to Dec 31, 2026",
    ctaUrl: "https://app.harmonious.co/financial-copies",
    ctaLabel: "Open the statements",
  },
} satisfies TemplateEntry;
