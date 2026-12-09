import { Body, Button, Container, Head, Heading, Html, Preview, Text } from "@react-email/components";
import type { TemplateEntry } from "./registry";

interface Props { fundName?: string; callNumber?: string | number; amountDue?: string; dueDate?: string; portalUrl?: string }

function CapitalCallNotice({ fundName = "Your fund", callNumber, amountDue, dueDate, portalUrl = "https://app.harmonious.co" }: Props) {
  return (
    <Html lang="en"><Head /><Preview>{fundName}: capital call{callNumber ? ` ${callNumber}` : ""}{amountDue ? `, ${amountDue} due` : ""}</Preview>
      <Body style={{ backgroundColor: "#ffffff", fontFamily: "Poppins, Arial, sans-serif", color: "#221F20" }}>
        <Container style={{ maxWidth: "560px", padding: "32px" }}>
          <Heading style={{ color: "#142647", fontFamily: "Rubik, Arial, sans-serif", fontSize: "22px" }}>Harmonious</Heading>
          <Heading style={{ fontSize: "20px" }}>{fundName}: capital call{callNumber ? ` ${callNumber}` : ""}</Heading>
          <Text style={{ fontSize: "16px" }}>{fundName} has issued a capital call.{amountDue ? ` Your total due is ${amountDue}` : ""}{dueDate ? `, due by ${dueDate}` : ""}.</Text>
          <Text style={{ fontSize: "16px" }}>Open the portal to see your notice and the fund's wire instructions, and to download the notice as a PDF.</Text>
          <Button href={portalUrl} style={{ backgroundColor: "#142647", color: "#ffffff", padding: "12px 20px", borderRadius: "6px" }}>View capital call</Button>
          <Text style={{ fontSize: "13px", color: "#555555", marginTop: "24px" }}>Always confirm wire instructions in the portal before sending. Harmonious never sends changed bank details by email.</Text>
        </Container>
      </Body>
    </Html>
  );
}

export const template = {
  component: CapitalCallNotice,
  subject: (d: Record<string, any>) => `${d["fundName"] ?? "Your fund"}: capital call${d["callNumber"] ? ` ${d["callNumber"]}` : ""}`,
  displayName: "Capital call notice (investor)",
  previewData: { fundName: "Example Fund", callNumber: 1, amountDue: "$25,000.00", dueDate: "January 15, 2027" },
} satisfies TemplateEntry;
