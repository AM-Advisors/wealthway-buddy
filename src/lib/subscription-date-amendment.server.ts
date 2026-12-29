import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assertOnboardingAccess, investorDeskActor } from "./investor-onboarding.server";
import { amendmentProblem, amendmentText, bindAmendmentSources, investorAgreementSigningDate, type AmendmentInput, type AmendmentSource, type DateAmendment } from "./subscription-date-amendment";
import { isSubscriptionAgreementCategory } from "./subscription-commitment";
const db = () => supabaseAdmin as any;
async function access(userId:string,onboardingId:string,manage=false) {
 const a = await assertOnboardingAccess(userId,onboardingId);
 if(a.row.removed_at || a.row.merged_into_onboarding_id) throw new Error("This investment is not available.");
 if(manage) { const actor = await investorDeskActor(userId,a.row.offering_id); if(actor.viaTeam) throw new Error("Only the fund manager or Harmonious can prepare amendments."); }
 return a;
}
function result(r:any,label:string):any[] { if(r.error) throw new Error(label); return r.data ?? []; }
async function sourceFingerprint(source:Omit<AmendmentSource,"fingerprint">):Promise<AmendmentSource> {
 const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(source)));
 return {...source,fingerprint:Array.from(new Uint8Array(bytes)).map((b)=>b.toString(16).padStart(2,"0")).join("")};
}
/** Exact-investment signed originals only. Upload/creation dates never substitute for signing dates. */
export async function dateAmendmentSources(row:any):Promise<AmendmentSource[]> {
 const d=db(); const out:Omit<AmendmentSource,"fingerprint">[]=[];
 const prior=result(await d.from("prior_signed_documents").select("id,title,document_kind,signed_on,signed_on_confirmed,replaces_id").eq("onboarding_id",row.id).eq("document_kind","subscription_agreement").order("id").limit(101),"Signed copies could not be loaded.");
 if(prior.length>100) throw new Error("More than 100 signed copies need review. Contact Harmonious before preparing an amendment.");
 const withdrawn=await (await import("./prior-signed-documents.server")).withdrawnPriorDocIds(d,[row.id]);
 const replaced=new Set(prior.map((p:any)=>p.replaces_id).filter(Boolean));
 for(const p of prior) if(!withdrawn.has(p.id)&&!replaced.has(p.id)) out.push({key:`prior:${p.id}`,title:String(p.title||"Subscription Agreement"),version:null,signedAt:p.signed_on??null,dateConfirmed:p.signed_on_confirmed!==false});
 const classes=result(await d.from("investment_class_agreements").select("id,class_name,agreement_title,agreement_version,signed_at,status").eq("onboarding_id",row.id).order("id").limit(101),"Class agreements could not be loaded.");
 if(classes.length>100) throw new Error("More than 100 class agreements need review. Contact Harmonious before preparing an amendment.");
 for(const c of classes) if(c.signed_at) out.push({key:`class:${c.id}`,title:`${c.agreement_title||"Subscription Agreement"} · ${c.class_name}`,version:c.agreement_version==null?null:String(c.agreement_version),signedAt:c.signed_at,dateConfirmed:true});
 if(row.application_id) {
  const sigs=result(await d.from("document_signatures").select("id,offering_document_id,template_version_id,provider,provider_status,provider_completed_at,signed_at,cancelled_at").eq("application_id",row.application_id).order("id").limit(101),"Signed agreements could not be loaded.");
  if(sigs.length>100) throw new Error("More than 100 signature records need review. Contact Harmonious before preparing an amendment.");
  const docs=sigs.length?result(await d.from("offering_documents").select("id,title,doc_type,document_category").eq("offering_id",row.offering_id).in("id",[...new Set(sigs.map((s:any)=>s.offering_document_id))]),"Fund documents could not be loaded."):[];
  const signerRows=sigs.length?result(await d.from("document_signature_signers").select("signature_id,signed_at,status,role_key,signer_user_id").in("signature_id",sigs.map((s:any)=>s.id)).eq("status","signed").neq("role_key","fund_manager"),"Investor signature evidence could not be loaded."):[];
  const sealed=await (await import("./sealed-records.server")).sealedIds(d,"document_template_versions");
  for(const s of sigs) {
   const doc=docs.find((v:any)=>v.id===s.offering_document_id&&isSubscriptionAgreementCategory(v.document_category??v.doc_type));
   if(!doc||s.cancelled_at||(s.template_version_id&&sealed.has(s.template_version_id))) continue;
   const times=signerRows.filter((v:any)=>v.signature_id===s.id&&v.signed_at).map((v:any)=>String(v.signed_at)).sort();
   const evidence=investorAgreementSigningDate(s,times); if(!evidence.signedEvidence) continue;
   out.push({key:`signature:${s.id}`,title:String(doc.title),version:null,signedAt:evidence.signedAt,dateConfirmed:Boolean(evidence.signedAt)});
  }
 }
 const snap=row.executed_snapshot;
 if(snap?.signedAt && !out.some((s)=>s.key.startsWith("signature:")||s.key.startsWith("class:"))) out.push({key:`snapshot:${row.id}`,title:"Subscription Agreement (submitted copy)",version:row.document_template_version==null?null:String(row.document_template_version),signedAt:String(snap.signedAt),dateConfirmed:true});
 if(out.length>100) throw new Error("This investment has more than 100 signed agreements. Review a smaller set with Harmonious before preparing an amendment.");
 return Promise.all(out.map(sourceFingerprint));
}
function view(r:any):DateAmendment { return {id:String(r.id),approach:r.date_approach,effectiveDate:r.effective_date??null,agreements:r.agreements,reason:String(r.reason),text:String(r.amendment_text),status:String(r.status),requestedAt:String(r.requested_at),signedAt:r.signed_at??null,signerName:r.signer_name??null}; }
export async function listDateAmendments(userId:string,onboardingId:string) {
 const a=await access(userId,onboardingId);
 const canManage=a.role==="staff"||a.role==="manager";
 const rows=result(await db().from("subscription_date_amendments").select("*",{count:"exact"}).eq("onboarding_id",onboardingId).order("requested_at",{ascending:false}).order("id").limit(100),"Amendments could not be loaded.");
 const canSign=a.row.investor_user_id===userId;
 const amendments=rows.map(view);
 const signingBlockers=canSign&&amendments.some((r)=>r.status==="open")?await (await import("./investor-onboarding.server")).onboardingSigningBlockers(onboardingId):[];
 return {canManage,canSign,signingBlockers,sources:canManage?await dateAmendmentSources(a.row):[],amendments};
}
export async function requestDateAmendment(userId:string,input:AmendmentInput) {
 const a=await access(userId,input.onboardingId,true);
 const problem=amendmentProblem(input); if(problem) throw new Error(problem);
 const agreements=bindAmendmentSources(input,await dateAmendmentSources(a.row));
 const text=amendmentText(input,agreements);
 const {data,error}=await db().from("subscription_date_amendments").insert({offering_id:a.row.offering_id,onboarding_id:a.row.id,date_approach:input.approach,effective_date:input.approach==="effective_date"?input.effectiveDate:null,agreements,reason:input.reason,amendment_text:text,requested_by:userId}).select("id").single();
 if(error||!data) throw new Error("The amendment could not be saved.");
 return {id:String(data.id)};
}
async function amendment(userId:string,id:string,manage=false) {
 const {data:r,error}=await db().from("subscription_date_amendments").select("*").eq("id",id).maybeSingle();
 if(error||!r) throw new Error("That amendment is not available.");
 const a=await access(userId,r.onboarding_id,manage); return {a,r};
}
export async function signDateAmendment(userId:string,input:{id:string;signerName:string;agreed:boolean;text:string}) {
 const {a,r}=await amendment(userId,input.id);
 if(a.row.investor_user_id!==userId) throw new Error("Only the investor can sign this amendment from their own account.");
 if(r.status!=="open") throw new Error("This amendment is already signed or cancelled.");
 if(!input.agreed||input.signerName.trim().length<2||input.text!==r.amendment_text) throw new Error("Read and agree to the exact amendment, then enter your full legal name.");
 await (await import("./investor-onboarding.server")).assertOnboardingSigningVerification(a.row.id);
 // No source mutation: these are pinned facts, and the new signature binds this exact text.
 const {data,error}=await db().from("subscription_date_amendments").update({status:"signed",signed_by:userId,signer_name:input.signerName.trim(),signed_at:new Date().toISOString(),signature:{amendmentText:r.amendment_text,agreed:true,signerName:input.signerName.trim(),disclosureVersion:1}}).eq("id",r.id).eq("status","open").select("id,signed_at").maybeSingle();
 if(error||!data) throw new Error("This amendment changed. Reload before signing.");
 return {signedAt:String(data.signed_at)};
}
export async function cancelDateAmendment(userId:string,input:{id:string;reason:string}) {
 const {r}=await amendment(userId,input.id,true);
 const {data,error}=await db().from("subscription_date_amendments").update({status:"cancelled",cancelled_by:userId,cancellation_reason:input.reason}).eq("id",r.id).eq("status","open").select("id").maybeSingle();
 if(error||!data) throw new Error("This amendment is already signed or cancelled."); return {ok:true};
}
export async function dateAmendmentCopy(userId:string,id:string) {
 const {a,r}=await amendment(userId,id);
 const {investmentNames,storeRecordCopy}=await import("./subscription-commitment.server");
 const names=await investmentNames(db(),a.row);
 const bytes=await (await import("./record-pdf")).buildRecordPdf({title:"Subscription agreement date amendment",subtitle:`${names.fund} · ${names.investor}`,sections:[{heading:r.status==="signed"?"Signed amendment":"Not signed",lines:r.amendment_text.split("\n\n")},{heading:"Signature record",lines:r.status==="signed"?[`Signed by: ${r.signer_name}`,`Signed at: ${r.signed_at}`,"Separate electronic signature on this amendment only."]:[r.status==="cancelled"?"Cancelled. This amendment did not take effect.":"Awaiting the investor's signature. This amendment has not taken effect."]}],footer:"Original agreements and their actual signing timestamps remain unchanged."});
 return storeRecordCopy(db(),`subscription-date-amendments/${r.onboarding_id}/${r.id}-${r.status}.pdf`,bytes);
}
