import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group";
import { dateAmendmentsFn, requestDateAmendmentFn, signDateAmendmentFn, cancelDateAmendmentFn, dateAmendmentCopyFn } from "@/lib/subscription-date-amendment.functions";
import { amendmentProblem, amendmentText, type DateApproach, type AmendmentInput, type AmendmentSource, type DateAmendment } from "@/lib/subscription-date-amendment";
import { AmendmentEmailStatus, amendmentEmailToast } from "./amendment-email-status";
const key = (id:string) => ["subscription-date-amendments",id];
export function DateAmendmentPanel({onboardingId,audience,onGoToVerification}:{onboardingId:string;audience:"team"|"investor";onGoToVerification?:(()=>void)|undefined}) {
 const load=useServerFn(dateAmendmentsFn); const qc=useQueryClient(); const [open,setOpen]=useState(false);
 const q=useQuery({queryKey:key(onboardingId),queryFn:()=>load({data:{onboardingId}}),retry:false});
 if(q.isError) return <p role="alert">Agreement date amendments could not be loaded. Reload to try again.</p>;
 if(!q.data) return null;
 const d=q.data;
 if(audience==="investor"&&!d.amendments.length) return null;
 const blockers=d.signingBlockers??[];
 return <Card><CardHeader><CardTitle className="text-lg">Agreement date amendments</CardTitle></CardHeader><CardContent className="space-y-4">
  <p className="text-sm text-muted-foreground">A separate amendment connects dates across signed subscription agreements. Original documents, actual signing timestamps and investment amounts stay unchanged.</p>
  {audience==="team"&&d.canManage?<><Button onClick={()=>setOpen(true)} disabled={d.sources.length<2}>Prepare date amendment</Button>{d.sources.length<2?<p className="text-sm text-muted-foreground">At least two signed subscription agreements are needed.</p>:null}</>:null}
  {d.amendments.length===100?<p className="text-sm text-muted-foreground">Showing the latest 100 amendments. Earlier records are retained.</p>:null}
  {d.amendments.map((r)=><AmendmentCard key={r.id} row={r} onboardingId={onboardingId} canSign={audience==="investor"&&d.canSign} signingBlockers={blockers} onGoToVerification={onGoToVerification} canManage={audience==="team"&&d.canManage} onChanged={()=>qc.invalidateQueries({queryKey:key(onboardingId)})}/>)}
  <AmendmentDialog open={open} onOpenChange={setOpen} onboardingId={onboardingId} sources={d.sources} onSaved={()=>qc.invalidateQueries({queryKey:key(onboardingId)})}/>
 </CardContent></Card>;
}
function AmendmentDialog({open,onOpenChange,onboardingId,sources,onSaved}:{open:boolean;onOpenChange:(v:boolean)=>void;onboardingId:string;sources:AmendmentSource[];onSaved:()=>Promise<unknown>}) {
 const request=useServerFn(requestDateAmendmentFn);
 const [approach,setApproach]=useState<DateApproach>("per_agreement"); const [effective,setEffective]=useState(""); const [reason,setReason]=useState(""); const [selected,setSelected]=useState<AmendmentInput["agreements"]>([]); const [reviewed,setReviewed]=useState(false); const [busy,setBusy]=useState(false);
 const input:AmendmentInput={onboardingId,approach,effectiveDate:approach==="effective_date"?effective||null:null,reason,agreements:selected};
 const issue=amendmentProblem(input);
 const bound=selected.flatMap((a)=>{const source=sources.find((s)=>s.key===a.key);return source?[{...a,source}]:[];});
 const text=amendmentText(input,bound);
 const edit=(k:string,f:"agreementDate"|"signedDate"|"evidence",v:string)=>{setReviewed(false);setSelected((prev)=>prev.map((a)=>a.key===k?{...a,[f]:f === "evidence" ? v : v||null}:a));};
 async function save(){if(issue||!reviewed||busy)return;setBusy(true);try{const r=await request({data:input});await onSaved();onOpenChange(false);amendmentEmailToast("Amendment saved.",r.emails);}catch(e){toast.error((e as Error).message);}finally{setBusy(false);}}
 return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto"><DialogHeader><DialogTitle>Prepare agreement date amendment</DialogTitle></DialogHeader>
  <p className="text-sm">Choose original agreements, then the date approach. This does not backdate a signature or replace an original document.</p>
  <RadioGroup aria-label="Date approach" value={approach} onValueChange={(v)=>{setApproach(v as DateApproach);setReviewed(false);}}>
   <label className="flex items-start gap-2"><RadioGroupItem value="per_agreement"/>Match dates to each signed original</label>
   <label className="flex items-start gap-2"><RadioGroupItem value="effective_date"/>Use one effective date for the selected agreements</label>
  </RadioGroup>
  {approach==="effective_date"?<div><Label htmlFor="amendment-effective">Effective date</Label><Input id="amendment-effective" type="date" value={effective} onChange={(e)=>{setEffective(e.target.value);setReviewed(false);}}/></div>:null}
  <div className="space-y-3">{sources.map((s,i)=>{const a=selected.find((v)=>v.key===s.key);return <div key={s.key} className="space-y-2 rounded-lg border p-3">
   <label className="flex items-start gap-2"><Checkbox checked={Boolean(a)} onCheckedChange={(v)=>{setReviewed(false);setSelected((prev)=>v===true?[...prev,{key:s.key,fingerprint:s.fingerprint,agreementDate:null,signedDate:s.signedAt?.slice(0,10)??null,evidence:""}]:prev.filter((r)=>r.key!==s.key));}}/><span>{s.title}{s.version?` · Version ${s.version}`:""}</span></label>
   <p className="text-sm text-muted-foreground">Original recorded signing date: {s.signedAt??"Not confirmed"}{!s.dateConfirmed?" · Date needs evidence review":""}</p>
   {a&&approach==="per_agreement"?<div className="grid gap-3 sm:grid-cols-2"><div><Label htmlFor={`ad-date-${i}`}>Agreement date for {s.title}</Label><Input id={`ad-date-${i}`} type="date" value={a.agreementDate??""} onChange={(e)=>edit(s.key,"agreementDate",e.target.value)}/></div><div><Label htmlFor={`ad-sign-${i}`}>Recorded signing date for {s.title}</Label><Input id={`ad-sign-${i}`} type="date" value={a.signedDate??""} onChange={(e)=>edit(s.key,"signedDate",e.target.value)}/></div><div className="sm:col-span-2"><Label htmlFor={`ad-evidence-${i}`}>Date evidence for {s.title}</Label><Input id={`ad-evidence-${i}`} value={a.evidence} placeholder="For example: agreement heading and investor signature on page 8" onChange={(e)=>edit(s.key,"evidence",e.target.value)}/></div></div>:null}
  </div>;})}</div>
  <div><Label htmlFor="amendment-reason">Reason for amendment</Label><Textarea id="amendment-reason" value={reason} onChange={(e)=>{setReason(e.target.value);setReviewed(false);}}/></div>
  {selected.length>=2?<div><h3 className="font-semibold">Amendment the investor will sign</h3><p className="whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm">{text}</p></div>:null}
  <label className="flex items-start gap-2"><Checkbox checked={reviewed} onCheckedChange={(v)=>setReviewed(v===true)}/><span>I checked the selected originals and reviewed this exact amendment.</span></label>
  {issue?<p role="status" className="text-sm text-destructive">{issue}</p>:null}
  <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>onOpenChange(false)}>Cancel</Button><Button disabled={Boolean(issue)||!reviewed||busy} onClick={()=>void save()}>{busy?"Saving…":"Save and email for signature"}</Button></div>
 </DialogContent></Dialog>;
}
function AmendmentCard({row,onboardingId,canSign,signingBlockers,onGoToVerification,canManage,onChanged}:{row:DateAmendment;onboardingId:string;canSign:boolean;signingBlockers:string[];onGoToVerification?:(()=>void)|undefined;canManage:boolean;onChanged:()=>Promise<unknown>}) {
 const sign=useServerFn(signDateAmendmentFn);const cancel=useServerFn(cancelDateAmendmentFn);const copy=useServerFn(dateAmendmentCopyFn);
 const [name,setName]=useState("");const [agreed,setAgreed]=useState(false);const [busy,setBusy]=useState(false);const [confirm,setConfirm]=useState(false);
 async function run(fn:()=>Promise<unknown>){setBusy(true);try{await fn();await onChanged();}catch(e){toast.error((e as Error).message);}finally{setBusy(false);}}
 return <div className="space-y-3 rounded-lg border p-4"><p className="font-medium">{row.status==="signed"?"Signed amendment":row.status==="cancelled"?"Cancelled amendment":"Awaiting investor signature"} · {row.requestedAt.slice(0,10)}</p><p className="whitespace-pre-wrap text-sm">{row.text}</p>
  {row.signedAt?<p>Signed by {row.signerName} on {row.signedAt}</p>:null}
  {row.status==="open"&&canManage?<AmendmentEmailStatus kind="date" id={row.id} onboardingId={onboardingId}/>:null}
  <Button variant="outline" disabled={busy} onClick={()=>void run(async()=>{const r=await copy({data:{id:row.id}});const a=document.createElement("a");a.href=r.url;a.rel="noreferrer";a.download="subscription-date-amendment.pdf";document.body.appendChild(a);a.click();a.remove();})}>Download amendment</Button>
  {row.status==="open"&&canSign?(signingBlockers.length?<div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
   <p className="font-medium">Finish verification before you sign</p>
   <ul className="list-disc space-y-1 pl-5 text-muted-foreground">{signingBlockers.map((b)=><li key={b}>{b}</li>)}</ul>
   <p className="text-muted-foreground">You can sign this amendment once verification is finished.</p>
   {onGoToVerification?<Button size="sm" onClick={onGoToVerification}>Go to verification</Button>:null}
  </div>:<div className="space-y-3"><label className="flex items-start gap-2"><Checkbox checked={agreed} onCheckedChange={(v)=>setAgreed(v===true)}/><span>I have read this amendment, agree to its date clarifications and consent to signing it electronically. I understand my earlier signatures and original agreements remain unchanged.</span></label><Label htmlFor={`amendment-name-${row.id}`}>Type your full legal name to sign the amendment</Label><Input id={`amendment-name-${row.id}`} value={name} autoComplete="name" onChange={(e)=>setName(e.target.value)}/><Button disabled={!agreed||name.trim().length<2||busy} onClick={()=>setConfirm(true)}>Sign amendment</Button>
   <Dialog open={confirm} onOpenChange={setConfirm}><DialogContent><DialogHeader><DialogTitle>Sign this amendment?</DialogTitle></DialogHeader><p>This signs only the date amendment. It cannot change the actual signing dates on your earlier agreements.</p><Button variant="outline" onClick={()=>setConfirm(false)}>Go back</Button><Button disabled={busy} onClick={()=>void run(async()=>{await sign({data:{id:row.id,signerName:name,agreed,text:row.text}});setConfirm(false);toast.success("Amendment signed.");})}>Confirm and sign amendment</Button></DialogContent></Dialog>
  </div>):null}
  {row.status==="open"&&canManage?<Button variant="ghost" disabled={busy} onClick={()=>{const reason=window.prompt("Why are you cancelling this amendment?");if(reason?.trim())void run(()=>cancel({data:{id:row.id,reason}}));}}>Cancel amendment</Button>:null}
 </div>;
}
