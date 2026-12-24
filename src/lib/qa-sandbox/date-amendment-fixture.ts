import { amendmentProblem, amendmentText, bindAmendmentSources, type AmendmentInput, type AmendmentSource } from "@/lib/subscription-date-amendment";
import type { QaInvestorChanges } from "./investor-changes-fixture";
export const QA_DATE_AMENDMENT_FNS=["dateAmendmentsFn","requestDateAmendmentFn","signDateAmendmentFn","cancelDateAmendmentFn","dateAmendmentCopyFn"] as const;
export const QA_DATE_SOURCES:AmendmentSource[]=[
 {key:"prior:one",title:"Subscription Agreement, first investment",version:null,signedAt:"2024-05-29",dateConfirmed:true,fingerprint:"fictional-source-one"},
 {key:"prior:two",title:"Subscription Agreement, second investment",version:null,signedAt:"2025-02-06",dateConfirmed:true,fingerprint:"fictional-source-two"},
];
export function handleQaDateAmendment(fn:string,data:any,role:string,state:QaInvestorChanges):unknown {
 const list=state.amendments??=[];
 const staff=()=>{if(!["staff","manager"].includes(role))throw new Error("Only the fund manager or Harmonious can prepare amendments.");};
 switch(fn){
 case "dateAmendmentsFn":return {canManage:true,canSign:true,sources:QA_DATE_SOURCES,amendments:list};
 case "requestDateAmendmentFn":{staff();const input=data as AmendmentInput;const problem=amendmentProblem(input);if(problem)throw new Error(problem);const bound=bindAmendmentSources(input,QA_DATE_SOURCES);const id=`bbbbbbbb-bbbb-4bbb-8bbb-${String(++state.seq).padStart(12,"0")}`;list.unshift({id,approach:input.approach,effectiveDate:input.effectiveDate,agreements:bound,reason:input.reason,text:amendmentText(input,bound),status:"open",requestedAt:new Date().toISOString(),signedAt:null,signerName:null});return {id,emails:[{signerKey:"investor",name:"Jordan Example",outcome:"sent" as const}]};}
 case "signDateAmendmentFn":{const r=list.find((a)=>a.id===data.id);if(!r||r.status!=="open")throw new Error("This amendment is already signed or cancelled.");if(!data.agreed||data.text!==r.text||data.signerName.trim().length<2)throw new Error("Read and agree to the exact amendment, then enter your full legal name.");r.status="signed";r.signerName=data.signerName;r.signedAt=new Date().toISOString();return {signedAt:r.signedAt};}
 case "cancelDateAmendmentFn":{staff();const r=list.find((a)=>a.id===data.id);if(!r||r.status!=="open")throw new Error("This amendment is already signed or cancelled.");r.status="cancelled";return {ok:true};}
 case "dateAmendmentCopyFn":{const r=list.find((a)=>a.id===data.id);if(!r)throw new Error("Not found");return (async()=>{const bytes=await (await import("@/lib/record-pdf")).buildRecordPdf({title:"Subscription agreement date amendment",sections:[{heading:r.status==="signed"?"Signed amendment":"Not signed",lines:r.text.split("\n\n")},{heading:"Signature",lines:[r.signerName??"Not signed",r.signedAt??"Awaiting signature"]}]});return {url:URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer],{type:"application/pdf"}))};})();}
 default:throw new Error("This amendment action is not modeled.");
 }
}
