// Generate JSON-formatted YAML so API contracts avoid YAML's implicit scalar rules.
import {writeFileSync} from "node:fs";
const str=(maxLength)=>({type:"string",...(maxLength?{maxLength}:{})});
const uuid={type:"string",format:"uuid"},boolean={type:"boolean"},timestamp={type:"string",format:"date-time"};
const object=(properties,required=Object.keys(properties))=>({type:"object",additionalProperties:false,properties,required});
const array=(items)=>({type:"array",items});
const ref=(name)=>({$ref:`#/components/schemas/${name}`});
const credentials=object({email:{type:"string",format:"email",maxLength:254},password:{type:"string",minLength:12,maxLength:72}});
const schemas={
 Problem:object({type:str(),title:str(),status:{type:"integer",minimum:400,maximum:599},detail:str()},["type","title","status"]),
 User:object({id:uuid,email:{type:"string",format:"email"}}),
 Workspace:object({id:uuid,name:str(120),role:{enum:["owner","admin","agent"]},profile:ref("Profile")}),
 Profile:object({business:str(300),timezone:str(),team_done:boolean}),
 Member:object({id:uuid,email:str(),role:{enum:["owner","admin","agent"]},available:boolean}),
 Connection:object({status:{enum:["connected","disconnected"]},mode:{enum:["fake","live"]},local:boolean,phone_id:str(),waba_id:str()},["status","local"]),
 ConnectionSetup:object({local:boolean,ready:boolean,checks:array(object({id:str(),label:str(),ready:boolean}))}),
 Conversation:object({id:uuid,name:str(),phone:str(),status:{enum:["open","closed"]},assigned_to:{type:["string","null"],format:"uuid"},unread:{type:"integer"},human:boolean,tags:array(str(40)),last_inbound:{type:["string","null"],format:"date-time"},updated_at:timestamp,last_message_at:{type:["string","null"],format:"date-time"},last_message_direction:{type:["string","null"],enum:["inbound","outbound",null]},last_message_state:{type:["string","null"]},preview:str()}),
 Message:object({id:uuid,position:{type:"integer"},body:str(4096),direction:{enum:["inbound","outbound","note"]},state:{enum:["received","queued","retrying","sending","uncertain","confirmed","sent","delivered","read","failed","private"]},failure:str(),media_id:{type:["string","null"],format:"uuid"},media_state:{enum:["","pending","ready","failed","unsupported"]},media_failure:str(),created_at:timestamp}),
 MessageInput:object({body:str(4096),media_id:{type:"string",description:"UUID of workspace-owned upload, or empty string"},client_key:{type:"string",minLength:8,maxLength:100},note:boolean,template:str(),language:str(),template_values:{type:"array",maxItems:20,items:{type:"string",minLength:1,maxLength:1024},description:"Ordered nonempty single-line text values matching all positional body parameters. Server enforces byte limits and renders the stored body."}},["client_key"]),
 ConversationUpdate:object({assigned_to:{type:"string",description:"Workspace member UUID; empty string unassigns"},auto:boolean,status:{enum:["open","closed"]},tags:{type:"array",maxItems:10,items:str(40)},read:boolean,takeover:boolean},[]),
 Option:object({label:str(100),next:str(64)}),
 Node:object({id:{type:"string",minLength:1,maxLength:64},type:{enum:["start","message","choice","condition","handover"]},text:str(4096),next:str(64),else:str(64),rule:{enum:["contains","business_hours"]},match:str(200),options:{type:"array",minItems:2,maxItems:8,items:ref("Option")},x:{type:"number"},y:{type:"number"}},["id","type"]),
 Graph:object({nodes:{type:"array",minItems:2,maxItems:30,items:ref("Node")}}),
 Step:object({node:str(),messages:array(str()),done:boolean,handover:boolean}),
 ID:object({id:uuid}),
 Template:object({name:str(),language:str(),body:str(),footer:str(),parameters:array(str())}),
 Audit:object({id:{type:"integer"},action:str(),user_id:{type:["string","null"],format:"uuid"},created_at:timestamp}),
};
const paths={};
function route(path,method,id,summary,{input,output,status=200,publicRoute=false,description="",query=[],binary=false,stream=false}={}){
 const parameters=[...path.matchAll(/\{([^}]+)\}/g)].map(m=>({name:m[1],in:"path",required:true,schema:uuid}));
 parameters.push(...query.map(([name,schema])=>({name,in:"query",schema})));
 if(!["get","head"].includes(method)&&!path.startsWith("/webhooks/"))parameters.push({name:"Origin",in:"header",required:true,schema:str(),description:"Must exactly match APP_ORIGIN"},{name:"X-CSRF",in:"header",required:true,schema:{const:"1",type:"string"}});
 const responses={[status]:{description:stream?"SSE revisions; reconnect and refetch after each event":"Success",...(output?{content:{[stream?"text/event-stream":"application/json"]:{schema:output}}}:{})},default:{$ref:"#/components/responses/Problem"},"400":{$ref:"#/components/responses/Problem"},"403":{$ref:"#/components/responses/Problem"}};
 if(!publicRoute)responses[401]={$ref:"#/components/responses/Problem"};
 const requestBody=input?{required:true,content:{[binary?"application/octet-stream":"application/json"]:{schema:input}}}:undefined;
 (paths[path]??={})[method]={operationId:id,summary,description,security:publicRoute?[]:[{session:[]}],...(parameters.length?{parameters}:{}),...(requestBody?{requestBody}:{}),responses};
}
const p="/api/v1",w=p+"/workspaces/{workspace}",c=w+"/conversations/{conversation}";
route("/healthz","get","health","Check API and database readiness",{publicRoute:true,output:object({status:{const:"ok",type:"string"}})});
route(p+"/auth/signup","post","signup","Register account",{input:credentials,status:201,publicRoute:true});
route(p+"/auth/login","post","login","Create HTTP-only session cookie",{input:credentials,status:204,publicRoute:true});
route(p+"/auth/logout","post","logout","Revoke session and clear cookie",{status:204});
route(p+"/auth/session","get","session","Look up current user",{output:ref("User")});
route(p+"/auth/password-reset","post","requestReset","Email a single-use 30-minute password reset link",{input:object({email:{type:"string",format:"email",maxLength:254}}),status:202,publicRoute:true});
route(p+"/auth/password-reset/confirm","post","confirmReset","Change password and revoke all sessions",{input:object({token:str(),password:credentials.properties.password}),status:204,publicRoute:true});
route(p+"/workspaces","get","workspaces","List authenticated memberships",{output:array(ref("Workspace"))});
route(p+"/workspaces","post","createWorkspace","Create workspace and owner membership atomically",{input:object({name:{type:"string",minLength:1,maxLength:120}}),output:ref("ID"),status:201});
route(w,"patch","profile","Save resumable business onboarding (owner/admin)",{input:ref("Profile"),status:204});
route(w+"/members","get","members","List workspace teammates",{output:array(ref("Member"))});
route(w+"/availability","patch","availability","Set current member availability",{input:object({available:boolean}),status:204});
route(w+"/invitations","post","invite","Email a single-use 48-hour team invitation (owner/admin)",{input:object({email:{type:"string",format:"email"},role:{enum:["admin","agent"]}}),status:201});
route(p+"/invitations/accept","post","acceptInvite","Accept invitation for the signed-in email",{input:object({token:str()}),output:ref("ID")});
route(w+"/connection","get","connection","Read connection status (credentials never returned)",{output:ref("Connection")});
route(w+"/connection/setup","get","connectionSetup","Inspect live service readiness (owner/admin)",{output:ref("ConnectionSetup"),description:"Configuration booleans only; never returns secrets or calls Meta. Ready describes server configuration, not approval, registration, webhook delivery or account eligibility. Local/test mode is never ready for live credentials."});
route(w+"/connection","put","connect","Verify and connect WhatsApp (owner/admin)",{input:object({mode:{enum:["fake","live"]},phone_id:str(40),waba_id:str(40),token:str(4096)},["mode"]),status:204,description:"Fake is local/test-only. Live requires complete server setup and numeric phone/WABA IDs. Verifies that the phone belongs to the chosen WABA (up to ten pages) and requires a confirmed webhook subscription before storing encrypted credentials. Failure preserves an existing connection. 409: setup or ownership conflict; 422: account/token/permission rejection; 502: incomplete provider confirmation; 503: retryable provider failure, with Retry-After for rate limits."});
route(w+"/connection","delete","disconnect","Disconnect and erase encrypted credentials (owner/admin)",{status:204});
route(w+"/templates","get","templates","List approved body/footer templates with positional text parameters",{output:array(ref("Template")),description:"Returns the first 100 WABA templates filtered to approved supported definitions. Parameters are contiguous numeric body placeholders, up to 20. Named/richer components remain unsupported."});
const pagination=[["limit",{type:"integer",minimum:1,maximum:100,default:25}],["before",uuid]];
route(w+"/conversations","get","conversations","List conversations by latest message first",{output:array(ref("Conversation")),query:[...pagination,["status",{enum:["open","closed",""]}],["assigned",{enum:["me","unassigned",""]}]],description:"Sort by the latest inbound/outbound message arrival position, descending. Notes, read receipts, assignment, tags, status and delivery updates do not reorder chats or change the last-message timestamp/preview. Use the final returned ID as before; fewer than limit means no next page. Cursors and latest-message lookups are workspace scoped. Refresh the first page when new messages arrive."});
route(c,"patch","updateConversation","Assign, take over, tag, mark read or close/reopen a conversation",{input:ref("ConversationUpdate"),status:204,description:"Automatic assignment chooses an available member with the smallest open workload. Taking over or assigning stops automation permanently for this conversation."});
route(c,"get","conversation","Read the selected conversation independently of inbox filters",{output:ref("Conversation"),description:"Requires workspace membership and conversation ownership in that workspace. Keeps closed or reassigned selected threads current even when omitted from the list filter."});
route(c+"/messages","get","messages","Read paginated history newest first",{output:array(ref("Message")),query:pagination});
route(c+"/messages","post","send","Persist and queue a reply or private note",{input:ref("MessageInput"),output:ref("ID"),status:201,description:"client_key deduplicates per workspace (replay returns 200). Free-form sends require a customer message in the last 24 hours. Outside that window a currently approved supported template and its language are required. Provide every positional text variable in template_values. Approval/content are rechecked before send. 409 means disconnected or ineligible."});
route(c+"/audit","get","audit","Read most recent 100 conversation audit entries",{output:array(ref("Audit")),query:[["activity",{type:"boolean",description:"Only assignment and open/close activity; ordinary read and delivery events do not consume the 100-entry timeline limit."}]],description:"Assignment actions store a JSON payload after the assignment prefix with from, to and actor email snapshots. These records are scoped to the conversation workspace and committed atomically with assignment changes. Empty from/to means unassigned. Unchanged or rejected assignments produce no assignment event."});
route(c+"/messages/{message}/media/retry","post","retryInboundMedia","Retry a failed inbound attachment download",{status:202,description:"Requires authenticated workspace membership and a connected provider. Queues a bounded background download; only failed attachments can be retried. PNG/JPEG/PDF up to 5 MiB. Media source identifiers and temporary provider URLs are never returned."});
route(c+"/messages/{message}/resolve","post","resolveSend","Record a manually verified uncertain send outcome",{input:object({outcome:{enum:["received","not_sent"]},confirmed:{type:"boolean",const:true}}),status:204,description:"Only uncertain outbound messages in this workspace/conversation may be resolved. The teammate must check the recipient or provider records first. received records a human confirmation distinct from a Meta delivery receipt; not_sent allows a new reply. Confirmation is audited and never triggers an external send."});
route(w+"/media","post","upload","Upload PNG, JPEG or PDF (maximum 5 MiB)",{binary:true,input:{type:"string",format:"binary"},output:object({id:uuid,content_type:str()}),status:201});
route(w+"/media/{media}","get","downloadMedia","Download authenticated workspace-owned attachment",{});
paths[w+"/media/{media}"].get.responses[200].content={"application/octet-stream":{schema:{type:"string",format:"binary"}}};
route(w+"/events","get","events","Stream authenticated workspace revisions",{output:str(),stream:true,description:"SSE data contains revision; ID is the committed audit count so out-of-order transaction commits still notify. Always refetch after connect or reconnect. Sessions and membership are rechecked on every heartbeat."});
route(w+"/workflow","get","workflow","Read editable draft and active published version",{output:object({graph:ref("Graph"),published:{type:["string","null"],format:"uuid"}})});
route(w+"/workflow","put","saveWorkflow","Save workflow draft (owner/admin)",{input:ref("Graph"),status:204});
route(w+"/workflow/publish","post","publishWorkflow","Validate and publish immutable version (owner/admin)",{output:ref("ID"),status:201,description:"Rejects missing references, duplicate IDs, cycles, unreachable nodes, malformed node types and unbounded graphs. Existing runs retain their version."});
route(w+"/workflow/simulate","post","simulate","Run deterministic draft simulator without sending messages",{input:object({graph:ref("Graph"),node:str(),input:str(),at:timestamp,timezone:str()},["graph"]),output:ref("Step")});
route(w+"/fake/inbound","post","fakeInbound","Enqueue simulated customer message (local/test only)",{input:object({id:{type:"string",minLength:8,maxLength:100},phone:str(40),name:str(120),body:{type:"string",minLength:1,maxLength:4096},media_id:{type:"string",description:"Optional workspace-owned upload UUID or empty string"}},["id","phone","name","body"]),status:202,description:"Same ID deduplicates inbound messages. Optional media_id exercises asynchronous attachment processing using a workspace-owned local upload. Absent outside local/test. Fake replies containing [retry] fail once; [fail] fails permanently."});
route("/webhooks/meta","get","metaChallenge","Verify Meta webhook challenge",{publicRoute:true,output:str(),query:[["hub.mode",{const:"subscribe",type:"string"}],["hub.verify_token",str()],["hub.challenge",str()]]});
route("/webhooks/meta","post","metaWebhook","Verify signature and durably enqueue Meta event",{publicRoute:true,input:{type:"object",additionalProperties:true},description:"Requires X-Hub-Signature-256: sha256=<HMAC-SHA256 of exact raw body with Meta app secret>. A 200 acknowledges persisted events; processing is asynchronous and idempotent."});
paths["/webhooks/meta"].post.parameters=[{name:"X-Hub-Signature-256",in:"header",required:true,schema:str()}];
const spec={openapi:"3.1.0",info:{title:"Relay WhatsApp Support API",version:"0.2.0",description:"Local support MVP. All mutations require exact same-origin Origin and X-CSRF: 1, except public signature-verified webhooks. Cookie sessions resolve workspace membership before tenant queries."},servers:[{url:"/"}],paths,components:{securitySchemes:{session:{type:"apiKey",in:"cookie",name:"session"}},responses:{Problem:{description:"Problem response (invalid input, authentication, authorization, conflict, rate limit or temporary failure)",content:{"application/problem+json":{schema:ref("Problem")}}}},schemas}};
writeFileSync(new URL("../docs/openapi.yaml",import.meta.url),JSON.stringify(spec,null,2)+"\n");
