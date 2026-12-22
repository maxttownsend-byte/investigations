// DEMO-ONLY stand-in for @microsoft/managed-apps/data. Fictional people and events; used by `npm run demo`.
const iso=(d:number,h=10)=>{const t=new Date();t.setDate(t.getDate()+d);t.setHours(h,15,0,0);return t.toISOString();};
const day=(d:number)=>iso(d).slice(0,10);
const C=(v:string)=>({Value:v});
const me='alex.morgan@contoso.com';
const DATA:Record<string,any[]>={
 inv_leads:[{ID:1,Title:'Alex Morgan',LeadEmail:me,LeadRole:'HSE Lead',ApprovedToLevel:3,IsActive:C('Yes'),InMatrix:C('Yes')},
            {ID:2,Title:'Sam Patel',LeadEmail:'sam.patel@contoso.com',LeadRole:'Project Manager',ApprovedToLevel:2,IsActive:C('Yes'),InMatrix:C('Yes')}],
 inv_incidents:[
  {ID:1,Title:'INV-2026-014',RegisterNo:14,EventDateTime:iso(-9,9),ReportedDateTime:iso(-9,11),ReportedBy:'Jordan Lee',Setting:C('Office'),EventTitle:'Slip on oil spill in workshop',EventLocation:'Workshop, Unit A',EventType:C('Near miss'),Summary:'Engineer slipped on compressor oil left on the workshop floor. Recovered balance; no injury.',EventLevel:1,Stage:4,EventStatus:C('Open'),LeadName:'Alex Morgan',LeadEmail:me,LeadRole:'HSE Lead',LeadAppointed:iso(-8),Likelihood:3,Severity:2,RiskScore:6,ReportDue:day(2)},
  {ID:2,Title:'INV-2026-015',RegisterNo:15,EventDateTime:iso(-5,14),ReportedDateTime:iso(-5,15),ReportedBy:'Chris Novak',Setting:C('Site'),EventTitle:'Cylinder trolley tipped on ramp',EventLocation:'Example General Hospital – plant room',ProjectNo:'P-1042',ClientName:'Example Health Trust',EventType:C('Property damage'),Summary:'Gas cylinder trolley tipped while being moved down a wet ramp. Regulator damaged; nobody hurt.',EventLevel:2,Stage:2,EventStatus:C('Open'),LeadName:'Sam Patel',LeadEmail:'sam.patel@contoso.com',LeadRole:'Project Manager',LeadAppointed:iso(-4),Likelihood:3,Severity:4,RiskScore:12,ReportDue:day(5)},
  {ID:3,Title:'INV-2026-011',RegisterNo:11,EventDateTime:iso(-40,8),ReportedDateTime:iso(-40,9),ReportedBy:'Taylor Reed',Setting:C('Site'),EventTitle:'Minor cut from pipe deburring',EventLocation:'Example Clinic – riser 2',EventType:C('First aid'),Summary:'Small cut to finger while deburring copper pipe. First aid given on site.',EventLevel:1,Stage:9,EventStatus:C('Closed'),LeadName:'Alex Morgan',LeadEmail:me,LeadRole:'HSE Lead',ClosedAt:iso(-12),Likelihood:2,Severity:2,RiskScore:4}],
 inv_actions:[
  {ID:1,Title:'INV-2026-014-A1',ActionText:'Fit drip trays under the compressor test bench and add a floor check to the workshop close-down list.',Hierarchy:C('Engineering control'),ActionPriority:C('Medium'),IncidentID:1,OwnerName:'Workshop supervisor',DueDate:day(7),ActionStatus:C('Open')},
  {ID:2,Title:'INV-2026-015-A1',ActionText:'Add a ramp and surface check to the cylinder handling toolbox talk; use a two-person move on slopes.',Hierarchy:C('Administrative control'),ActionPriority:C('High'),IncidentID:2,OwnerName:'Sam Patel',DueDate:day(-1),ActionStatus:C('Open')},
  {ID:3,Title:'INV-2026-011-A1',ActionText:'Issue cut-resistant gloves for deburring and add them to the PPE matrix.',Hierarchy:C('PPE'),ActionPriority:C('Low'),IncidentID:3,OwnerName:'Stores',DueDate:day(-20),ActionStatus:C('Closed'),ClosedAt:day(-15)}],
 reportingform:[{ID:21,Title:'Wet floor near site welfare unit',Category:C('Hazard'),Severity:C('Minor'),Description:'Leaking urn has left the floor wet by the door.',Created:iso(-1),Status:C('New')}],
};
const ok=(data:any)=>({success:true,data});
export function getClient(_ds:any){return{
 async retrieveMultipleRecordsAsync(ds:string){return ok(DATA[ds]??[]);},
 async retrieveRecordAsync(ds:string,id:string){return ok((DATA[ds]??[]).find(r=>String(r.ID)===String(id))??null);},
 async createRecordAsync(_ds:string,r:any){return ok({ID:999,...r});},
 async updateRecordAsync(_ds:string,id:string,r:any){return ok({ID:Number(id),...r});},
 async deleteRecordAsync(){},
 async executeAsync(op:any){const n=op?.connectorOperation?.operationName;
   if(n==='MyProfile_V2')return ok({displayName:'Alex Morgan',mail:me,userPrincipalName:me});
   return ok({value:[]});},
};}
export type IOperationResult<T>={success:boolean;data:T;error?:any};
