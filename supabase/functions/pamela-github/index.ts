import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const ORIGIN = "https://myworld-4by.pages.dev";
const headers = {"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin","Content-Type":"application/json"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
const OWNER="Hourfly", REPO="Myworld", ADMIN="ugohjeremiah16@gmail.com";
const validBranch=(b:string)=>b.startsWith("pamela/") && /^[a-z0-9][a-z0-9._-]{2,60}$/.test(b.slice(7));
async function gh(path:string,token:string,init:RequestInit={}) {
 const r=await fetch("https://api.github.com"+path,{...init,headers:{"Accept":"application/vnd.github+json","Authorization":"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json",...(init.headers||{})}});
 const raw=await r.text(); let d:any={}; try{d=raw?JSON.parse(raw):{}}catch{d={message:raw.slice(0,300)}}
 if(!r.ok) throw new Error("GitHub API "+r.status+": "+String(d.message||"Request failed").slice(0,300)); return d;
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 try{
  const url=Deno.env.get("SUPABASE_URL"), anon=Deno.env.get("SUPABASE_ANON_KEY"), token=Deno.env.get("GITHUB_TOKEN");
  if(!url||!anon)return reply({error:"Supabase authentication is not configured."},503);
  if(!token)return reply({error:"GITHUB_TOKEN is missing from Supabase Edge Function secrets."},503);
  const bearer=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!bearer)return reply({error:"Sign in to the MyWorld administrator account."},401);
  const auth=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+bearer}},auth:{persistSession:false}});
  const {data,error}=await auth.auth.getUser(bearer);
  if(error||!data.user||String(data.user.email||"").toLowerCase()!==ADMIN)return reply({error:"Only the authorised MyWorld administrator can use Pamela's GitHub connection."},403);
  const body=await req.json().catch(()=>({})), action=String(body.action||"status");
  if(action==="status"){
   const [u,r]=await Promise.all([gh("/user",token),gh("/repos/"+OWNER+"/"+REPO,token)]);
   return reply({success:true,connected:true,github_login:u.login,repository:r.full_name,default_branch:r.default_branch,permissions:r.permissions||null,write_mode:"branch_and_pull_request_only"});
  }
  if(action==="read_file"){
   const path=String(body.path||""); if(!path||path.startsWith("/")||path.includes(".."))return reply({error:"Provide a valid repository-relative file path."},400);
   const f=await gh("/repos/"+OWNER+"/"+REPO+"/contents/"+path.split("/").map(encodeURIComponent).join("/"),token);
   if(f.type!=="file")return reply({error:"Requested path is not a file."},400);
   const encoded=String(f.content||"").replace(/\\s/g,""); const binary=atob(encoded); const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0)); const content=new TextDecoder().decode(bytes);
   return reply({success:true,path,sha:f.sha,content,encoding:"utf-8"});
  }
  if(action==="create_branch"){
   const branch=String(body.branch||""); if(!validBranch(branch))return reply({error:"Branch must start with pamela/ and use lowercase letters, numbers, dots, underscores or hyphens."},400);
   const base=await gh("/repos/"+OWNER+"/"+REPO+"/git/ref/heads/main",token);
   const created=await gh("/repos/"+OWNER+"/"+REPO+"/git/refs",token,{method:"POST",body:JSON.stringify({ref:"refs/heads/"+branch,sha:base.object.sha})});
   return reply({success:true,branch,sha:created.object.sha});
  }
  if(action==="write_file"){
   const branch=String(body.branch||""),path=String(body.path||""),content=String(body.content||"");
   if(!validBranch(branch))return reply({error:"Writes to main are blocked. Use a branch beginning with pamela/."},400);
   if(!path||path.startsWith("/")||path.includes("..")||content.length>500000)return reply({error:"Invalid path or file exceeds the 500 KB limit."},400);
   let sha:string|undefined;
   try{const old=await gh("/repos/"+OWNER+"/"+REPO+"/contents/"+path.split("/").map(encodeURIComponent).join("/")+"?ref="+encodeURIComponent(branch),token);sha=old.sha;}catch{}
   const saved=await gh("/repos/"+OWNER+"/"+REPO+"/contents/"+path.split("/").map(encodeURIComponent).join("/"),token,{method:"PUT",body:JSON.stringify({message:String(body.message||"Pamela: update "+path).slice(0,200),content:btoa(unescape(encodeURIComponent(content))),branch,...(sha?{sha}:{})})});
   return reply({success:true,path,branch,commit_sha:saved.commit.sha});
  }
  if(action==="create_pull_request"){
   const branch=String(body.branch||""); if(!validBranch(branch))return reply({error:"Pull requests must come from a pamela/ branch."},400);
   const pr=await gh("/repos/"+OWNER+"/"+REPO+"/pulls",token,{method:"POST",body:JSON.stringify({title:String(body.title||"Pamela proposed MyWorld update").slice(0,240),body:String(body.body||"Prepared by Pamela. Review all changes and checks before merging.").slice(0,5000),head:branch,base:"main",draft:true})});
   return reply({success:true,number:pr.number,url:pr.html_url,state:pr.state,draft:pr.draft});
  }
  return reply({error:"Unsupported action. Allowed: status, read_file, create_branch, write_file, create_pull_request."},400);
 }catch(e){console.error("Pamela GitHub integration error:",e);return reply({error:e instanceof Error?e.message:"GitHub integration failed."},502);}
});