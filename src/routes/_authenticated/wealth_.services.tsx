import { createFileRoute } from '@tanstack/react-router';
import { queryOptions } from '@tanstack/react-query';
import { getWealthServices } from '@/lib/wealth-services.functions';
import { WealthServicePicker } from '@/components/wealth-service-picker';

export const Route = createFileRoute('/_authenticated/wealth_/services')({
  loader: ({ context }) => context.queryClient.ensureQueryData(queryOptions({ queryKey: ['wealth-services'], queryFn: () => getWealthServices() })),
  head: () => ({ meta: [{ title: 'Portfolio and Report Card services | Harmonious' }, { name: 'description', content: 'Choose Portfolio and Report Card services for yourself or a fund you manage.' }, { property: 'og:title', content: 'Portfolio and Report Card services | Harmonious' }, { property: 'og:description', content: 'Choose Portfolio and Report Card services for yourself or a fund you manage.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }, { name: 'robots', content: 'noindex' }] }),
  errorComponent: () => <p className="p-8">Your service preferences could not be loaded. Refresh to try again.</p>,
  notFoundComponent: () => <p className="p-8">That page was not found.</p>,
  component: WealthServicePicker,
});
