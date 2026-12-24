import { Body, Container, Head, Heading, Hr, Html, Img, Link, Preview, Section, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'

interface Props {
  recipientName?: string
  fundName?: string
  distributionType?: string
  gross?: string
  withheld?: string
  fees?: string
  net?: string
  timing?: string
  items?: string[]
  ctaUrl?: string
  firstTime?: boolean
}

function DistributionInformationRequest({
  recipientName = 'there',
  fundName = 'your fund',
  distributionType = 'Distribution',
  gross = '',
  withheld = '',
  fees = '',
  net = '',
  timing = '',
  items = [],
  ctaUrl = 'https://app.harmonious.co/investor-distributions',
  firstTime = false,
}: Props) {
  const rows = [
    ['Type', distributionType],
    ['Gross amount', gross],
    ['Tax withheld', withheld],
    ['Fees', fees],
    ['Net to you', net],
    ['Planned payment', timing],
  ].filter(([, v]) => v)
  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>{`Upcoming distribution from ${fundName}: a few details are needed before payment`}</Preview>
      <Body style={{ backgroundColor: '#ffffff', fontFamily: 'Poppins, Helvetica, Arial, sans-serif', margin: 0, padding: '24px 0' }}>
        <Container style={{ backgroundColor: '#ffffff', border: '1px solid #e6ecf3', borderTop: '4px solid #5DC6D1', margin: '0 auto', maxWidth: '560px', padding: '40px' }}>
          <Section style={{ marginBottom: '24px' }}>
            <Img src="https://onboard.harmonious.co/__l5e/assets-v1/97373cb0-919a-4bb4-8395-b0b009111209/logo-navy.png" alt="Harmonious" height={28} style={{ display: 'block', height: '28px', width: 'auto' }} />
          </Section>
          <Heading as="h1" style={{ color: '#142647', fontFamily: 'Rubik, Poppins, Helvetica, Arial, sans-serif', fontSize: '20px', fontWeight: 700, margin: '0 0 16px' }}>
            Upcoming distribution from {fundName}
          </Heading>
          <Text style={text}>
            Hi {recipientName}, {fundName} has approved a distribution to you. Before it can be paid, we need a few details from you.
          </Text>
          <Section style={{ backgroundColor: '#f8fbfd', border: '1px solid #e6ecf3', padding: '16px 20px', margin: '8px 0 0' }}>
            <Text style={label}>Upcoming distribution, payment pending</Text>
            {rows.map(([k, v]) => (
              <Text key={k} style={{ ...text, margin: '4px 0' }}>{k}: <strong>{v}</strong></Text>
            ))}
            <Text style={{ ...muted, marginTop: '8px' }}>No payment has been sent yet. Amounts are final only once the payment is made.</Text>
          </Section>
          <Section style={{ border: '1px solid #e6ecf3', padding: '16px 20px', margin: '16px 0 0' }}>
            <Text style={label}>What we still need from you</Text>
            {items.map((s, i) => (
              <Text key={i} style={{ ...text, margin: '4px 0' }}>{i + 1}. {s}</Text>
            ))}
          </Section>
          <Text style={{ margin: '24px 0 0' }}>
            <Link href={ctaUrl} style={{ backgroundColor: '#142647', color: '#ffffff', display: 'inline-block', fontSize: '15px', fontWeight: 600, padding: '12px 22px', textDecoration: 'none' }}>
              Complete my information
            </Link>
          </Text>
          <Text style={{ ...muted, marginTop: '12px' }}>
            {firstTime
              ? 'This personal link lets you set up your account first, then shows you each item to complete.'
              : 'Sign in with this email address and you will see each item to complete.'}
            {' '}For your protection, bank details are confirmed with you before any payment is made. We will never ask you to send bank or tax details by email.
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
  component: DistributionInformationRequest,
  subject: (d: Record<string, any>) => `Upcoming distribution from ${d?.['fundName'] ?? 'your fund'}: information needed`,
  displayName: 'Distribution notice with information request',
  previewData: {
    recipientName: 'Jordan',
    fundName: 'Harmonious Walkthrough Fund',
    distributionType: 'Return of capital',
    gross: '$25,000.00',
    withheld: '$0.00',
    net: '$25,000.00',
    timing: 'As soon as your information is received',
    items: ['Add the bank account you want paid', 'Provide your tax form (W-9 or W-8)'],
    ctaUrl: 'https://app.harmonious.co/investor-distributions',
  },
} satisfies TemplateEntry
