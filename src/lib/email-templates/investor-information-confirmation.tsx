import { Body, Container, Head, Heading, Hr, Html, Img, Link, Preview, Section, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'

interface Props {
  recipientName?: string
  fundName?: string
  items?: string[]
  ctaUrl?: string
  firstTime?: boolean
}

function InvestorInformationConfirmation({
  recipientName = 'there',
  fundName = 'your fund',
  items = [],
  ctaUrl = 'https://app.harmonious.co/investor-distributions',
  firstTime = false,
}: Props) {
  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>{`${fundName} is preparing for an upcoming distribution. Please confirm your information.`}</Preview>
      <Body style={{ backgroundColor: '#ffffff', fontFamily: 'Poppins, Helvetica, Arial, sans-serif', margin: 0, padding: '24px 0' }}>
        <Container style={{ backgroundColor: '#ffffff', border: '1px solid #e6ecf3', borderTop: '4px solid #5DC6D1', margin: '0 auto', maxWidth: '560px', padding: '40px' }}>
          <Section style={{ marginBottom: '24px' }}>
            <Img src="https://onboard.harmonious.co/__l5e/assets-v1/97373cb0-919a-4bb4-8395-b0b009111209/logo-navy.png" alt="Harmonious" height={28} style={{ display: 'block', height: '28px', width: 'auto' }} />
          </Section>
          <Heading as="h1" style={{ color: '#142647', fontFamily: 'Rubik, Poppins, Helvetica, Arial, sans-serif', fontSize: '20px', fontWeight: 700, margin: '0 0 16px' }}>
            {fundName} is preparing for an upcoming distribution
          </Heading>
          <Text style={text}>
            Hi {recipientName}, {fundName} is preparing for an upcoming distribution. So that yours reaches you without delay, please take a moment to confirm that the information we have for you is correct.
          </Text>
          <Section style={{ backgroundColor: '#f8fbfd', border: '1px solid #e6ecf3', padding: '16px 20px', margin: '8px 0 0' }}>
            <Text style={label}>What we ask you to do</Text>
            <Text style={{ ...text, margin: '4px 0' }}>1. Review your contact details, tax form and the bank account you want paid</Text>
            <Text style={{ ...text, margin: '4px 0' }}>2. Confirm they are correct, or update anything that has changed</Text>
            <Text style={{ ...muted, marginTop: '8px' }}>No payment has been sent yet, and yours will wait until you confirm. You will receive a separate notice with your amount.</Text>
          </Section>
          {items.length ? (
            <Section style={{ border: '1px solid #e6ecf3', padding: '16px 20px', margin: '16px 0 0' }}>
              <Text style={label}>What we still need from you</Text>
              {items.map((s, i) => (
                <Text key={i} style={{ ...text, margin: '4px 0' }}>{i + 1}. {s}</Text>
              ))}
            </Section>
          ) : null}
          <Text style={{ margin: '24px 0 0' }}>
            <Link href={ctaUrl} style={{ backgroundColor: '#142647', color: '#ffffff', display: 'inline-block', fontSize: '15px', fontWeight: 600, padding: '12px 22px', textDecoration: 'none' }}>
              Confirm my information
            </Link>
          </Text>
          <Text style={{ ...muted, marginTop: '12px' }}>
            {firstTime
              ? 'This personal link lets you set up your account first, then shows your information to confirm.'
              : 'Sign in with this email address and you will see your information to confirm.'}
            {' '}For your protection, we will never ask you to send bank or tax details by email.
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
  component: InvestorInformationConfirmation,
  subject: (d: Record<string, any>) => `${d?.['fundName'] ?? 'Your fund'} is preparing for an upcoming distribution: please confirm your information`,
  displayName: 'Confirm your information before a distribution',
  previewData: {
    recipientName: 'Jordan',
    fundName: 'Harmonious Walkthrough Fund',
    items: ['Add the bank account you want paid'],
    ctaUrl: 'https://app.harmonious.co/investor-distributions',
  },
} satisfies TemplateEntry
