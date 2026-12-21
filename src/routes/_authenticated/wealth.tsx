import { createFileRoute } from '@tanstack/react-router';
import { queryOptions } from '@tanstack/react-query';
import { getWealthServices } from '@/lib/wealth-services.functions';
import { WealthWorkspace } from '@/components/wealth-workspace';
export const Route=createFileRoute('/_authenticated/wealth')({
  loader:({context})=>context.queryClient.ensureQueryData(queryOptions({queryKey:['wealth-services'],queryFn:()=>getWealthServices()})),
  head:()=>({meta:[{title:'What I own | Harmonious'},{name:'description',content:'Everything you own, owe and have committed, in one private place.'},{property:'og:title',content:'What I own | Harmonious'},{property:'og:description',content:'Everything you own, owe and have committed, in one private place.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary'},{name:'robots',content:'noindex'}]}),
  errorComponent:()=> <p className="p-8">Your wealth records could not be loaded. Refresh to try again.</p>,
  component:WealthWorkspace,
});