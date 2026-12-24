import { Body, Container, Head, Heading, Hr, Html, Img, Preview, Section, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'

interface Props {
  recipientName?: string
  fundName?: string
  asked?: number
  sent?: number
  lines?: string[]
}

/** Fund team copy: who was asked and what each still needs. Never carries an investor's personal link. */
function InvestorInformationConfirmationSummary({ recipientName = 'there', fundName = 'your fund', asked = 0, sent = 0, lines = [] }: Props) {
  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>{`${sent} of ${asked} ${fundName} investors were emailed about the upcoming distribution.`}</Preview>
      <Body style={{ backgroundColor: '#ffffff', fontFamily: 'Poppins, Helvetica, Arial, sans-serif', margin: 0, padding: '24px 0' }}>
        <Container style={{ backgroundColor: '#ffffff', border: '1px solid #e6ecf3', borderTop: '4px solid #5DC6D1', margin: '0 auto', maxWidth: '560px', padding: '40px' }}>
          <Section style={{ marginBottom: '24px' }}>
            <Img src="https://onboard.harmonious.co/__l5e/assets-v1/97373cb0-919a-4bb4-8395-b0b009111209/logo-navy.png" alt="Harmonious" height={28} style={{ display: 'block', height: '28px', width: 'auto' }} />
          </Section>
          <Heading as="h1" style={{ color: '#142647', fontFamily: 'Rubik, Poppins, Helvetica, Arial, sans-serif', fontSize: '20px', fontWeight: 700, margin: '0 0 16px' }}>
            {fundName} investors were asked to confirm their information
          </Heading>
          <Text style={text}>
            Hi {recipientName}, {sent} of {asked} investors were emailed that {fundName} is preparing for an upcoming distribution. Each was asked to confirm their information and provide anything missing. Their payment waits until they confirm.
          </Text>
          <Section style={{ border: '1px solid #e6ecf3', padding: '16px 20px' }}>
            <Text style={label}>Investors asked</Text>
            {lines.map((s, i) => (
              <Text key={i} style={{ ...text, fontSize: '13px', lineHeight: '20px', margin: '4px 0' }}>{s}</Text>
            ))}
          </Section>
          <Text style={{ ...muted, marginTop: '16px' }}>
            Open the fund in Harmonious to see who has confirmed and to send a reminder. This copy is for the fund team only.
          </Text>
          <Hr style={{ borderColor: '#e6ecf3', margin: '32px 0 16px' }} />
          <Text style={muted}>Harmonious · Questions? Reply to your Harmonious contact or email support@harmonious.co.</Text>
        </Container>
      </Body>
    </Html>
  )
}

const text = { color: '#221F20', fontSize: '15px', lineHeight: '24px', margin: '0 0 16px' }
const label = { color: '#6b7a90', fontSize: '12px', letterSpacing: '0.04em', margin: '0 0 6px', textTransform: 'uppercase' as const }
const muted = { color: '#6b7a90', fontSize: '12px', lineHeight: '18px', margin: 0 }

export const template = {
  component: InvestorInformationConfirmationSummary,
  subject: (d: Record<string, any>) => `${d?.['fundName'] ?? 'Your fund'}: investors asked to confirm their information`,
  displayName: 'Fund team summary of investor confirmation requests',
  previewData: {
    recipientName: 'Jordan',
    fundName: 'Harmonious Walkthrough Fund',
    asked: 2,
    sent: 1,
    lines: ['Avery Example: Emailed. Still needs: Bank account, Tax form', 'Blake Example: Not emailed, no email on file. Still needs: Account setup'],
  },
} satisfies TemplateEntry
