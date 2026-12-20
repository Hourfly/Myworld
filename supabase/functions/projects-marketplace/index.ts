import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors={ "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods":"POST, OPTIONS", "Content-Type":"application/json" };
const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:cors});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth=req.headers.get("authorization")||"",access=auth.replace(/^Bearer\s+/i,"");
  if(!access)return json({error:"Sign in to download this collection."},401);
  const admin=createClient(url,service,{auth:{persistSession:false}});
  const {data:authData,error:authError}=await admin.auth.getUser(access);
  const user=authData?.user;if(authError||!user)return json({error:"Your session has expired. Sign in again."},401);
  const body=await req.json().catch(()=>({})),action=String(body.action||"");
  if(action!=="download-authorize"&&action!=="download-wallet")return json({error:"Unknown Projects action."},400);
  const postId=String(body.post_id||"");
  if(!/^[0-9a-f-]{36}$/i.test(postId))return json({error:"Choose a valid collection."},400);
  const {data:post,error:postError}=await admin.from("projects_posts").select("id,poster_id,title,is_paid,price_kobo,status,media").eq("id",postId).maybeSingle();
  if(postError)throw postError;if(!post||post.status!=="published")return json({error:"This collection is no longer available."},404);
  const isAdmin=(user.email||"").toLowerCase()==="ugohjeremiah16@gmail.com";
  if(action==="download-wallet"){
   if(isAdmin&&user.id!==post.poster_id)return json({paid:true,free:true,post_id:post.id});
   const {data:purchase,error:purchaseError}=await admin.rpc("projects_pay_with_wallet",{p_user_id:user.id,p_post_id:post.id});
   if(purchaseError)return json({error:purchaseError.message||"Wallet payment could not be completed."},409);
   if(!purchase?.paid)return json({error:"Wallet payment has not been confirmed."},409);
   return json({paid:true,already_paid:!!purchase.already_paid,post_id:post.id,reference:purchase.reference||null,balance_kobo:purchase.balance_kobo??null});
  }
  const requiresPaidDownload=post.is_paid&&(!isAdmin||user.id===post.poster_id);
  const media=Array.isArray(post.media)?post.media:[];
  if(media.length<1||media.length>20)return json({error:"This collection has no downloadable files."},409);
  const result=[];
  for(const item of media){
   const path=String(item?.path||"");
   if(!path.startsWith(post.poster_id+"/"+post.id+"/"))continue;
   const {data:signed,error}=await admin.storage.from("projects-media").createSignedUrl(path,300,{download:String(item?.name||"download")});
   if(error)throw error;
   result.push({url:signed.signedUrl,name:String(item?.name||"file"),mime:String(item?.mime||"application/octet-stream")});
  }
  if(!result.length)return json({error:"The files could not be prepared for download."},409);
  if(requiresPaidDownload){
   const {data:consumed,error:consumeError}=await admin.from("projects_downloads")
    .update({download_consumed:true})
    .eq("post_id",post.id).eq("buyer_id",user.id).eq("payment_status","paid").eq("download_consumed",false)
    .select("id").maybeSingle();
   if(consumeError)throw consumeError;
   if(!consumed)return json({error:"Payment is required for every download. Please pay again to unlock this download.",payment_required:true,amount_kobo:post.price_kobo},402);
  }
  return json({success:true,title:post.title,files:result});
 }catch(e){console.error("Projects download authorization failed:",e);return json({error:e instanceof Error?e.message:"Download could not be authorized."},500)}
});