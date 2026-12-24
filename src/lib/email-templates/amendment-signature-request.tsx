import { Body, Container, Head, Heading, Hr, Html, Img, Link, Preview, Section, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'

interface Props {
  recipientName?: string
  amendmentTitle?: string
  fundName?: string
  ctaUrl?: string
}

function AmendmentSignatureRequest({
  recipientName = 'there',
  amendmentTitle = 'Subscription agreement amendment',
  fundName = 'your fund',
  ctaUrl = 'https://app.harmonious.co/home',
}: Props) {
  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>{`An amendment for ${fundName} is ready for your signature`}</Preview>
      <Body style={{ backgroundColor: '#ffffff', fontFamily: 'Poppins, Helvetica, Arial, sans-serif', margin: 0, padding: '24px 0' }}>
        <Container style={{ backgroundColor: '#ffffff', border: '1px solid #e6ecf3', borderTop: '4px solid #5DC6D1', margin: '0 auto', maxWidth: '560px', padding: '40px' }}>
          <Section style={{ marginBottom: '24px' }}>
            <Img src="https://onboard.harmonious.co/__l5e/assets-v1/97373cb0-919a-4bb4-8395-b0b009111209/logo-navy.png" alt="Harmonious" height={28} style={{ display: 'block', height: '28px', width: 'auto' }} />
          </Section>
          <Heading as="h1" style={{ color: '#142647', fontFamily: 'Rubik, Poppins, Helvetica, Arial, sans-serif', fontSize: '20px', fontWeight: 700, margin: '0 0 16px' }}>
            An amendment is ready for your signature
          </Heading>
          <Text style={text}>
            Hi {recipientName}, {fundName} has prepared an amendment to your subscription paperwork: {amendmentTitle}. Please review it and sign if you agree.
          </Text>
          <Section style={{ backgroundColor: '#f8fbfd', border: '1px solid #e6ecf3', padding: '16px 20px', margin: '8px 0 0' }}>
            <Text style={{ ...label }}>What to do</Text>
            <Text style={{ ...text, margin: '4px 0' }}>1. Open the amendment and read it in full</Text>
            <Text style={{ ...text, margin: '4px 0' }}>2. Sign it with your full legal name</Text>
          </Section>
          <Text style={{ margin: '24px 0 0' }}>
            <Link href={ctaUrl} style={{ backgroundColor: '#142647', color: '#ffffff', display: 'inline-block', fontSize: '15px', fontWeight: 600, padding: '12px 22px', textDecoration: 'none' }}>
              Review and sign
            </Link>
          </Text>
          <Text style={{ ...muted, marginTop: '12px' }}>
            Sign in with this email address to open it. Your earlier signed agreements stay on file unchanged, and the amendment takes effect only once it is signed.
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
  component: AmendmentSignatureRequest,
  subject: (d: Record<string, any>) => `Please review and sign: ${d?.['amendmentTitle'] ?? 'your amendment'}`,
  displayName: 'Amendment signature request',
  previewData: {
    recipientName: 'Jordan',
    amendmentTitle: 'Subscription agreement amount amendment',
    fundName: 'Example Fund',
    ctaUrl: 'https://app.harmonious.co/home',
  },
} satisfies TemplateEntry
