import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:cors});
const ADMIN="ugohjeremiah16@gmail.com";
const matches=(h:string,d:string)=>h===d||h.endsWith("."+d);
function checked(raw:string,kind:"page"|"image"|"video"="page"){let u:URL;try{u=new URL(raw)}catch{throw new Error("Paste a complete valid HTTPS link.");}const h=u.hostname.toLowerCase();if(u.protocol!=="https:"||u.username||u.password||!h||h==="localhost"||h.endsWith(".local")||h.endsWith(".localhost")||h.endsWith(".internal")||h.endsWith(".onion")||/^\d+(?:\.\d+){3}$/.test(h)||h==="[::1]"||h.startsWith("["))throw new Error("Only public HTTPS links are supported.");return u;}
function detectSource(u:URL){const h=u.hostname.toLowerCase().replace(/^www\\./,"");if(h==="t.me"||h.endsWith(".t.me")||h.includes("telegram"))return "Telegram";if(h==="pin.it"||h.endsWith(".pinterest.com")||h.includes("pinimg"))return "Pinterest";if(h.includes("instagram"))return "Instagram";if(h.includes("facebook")||h==="fb.watch")return "Facebook";if(h==="x.com"||h.includes("twitter")||h==="t.co")return "X / Twitter";if(h.includes("tiktok"))return "TikTok";if(h.includes("reddit")||h==="redd.it")return "Reddit";if(h.includes("tumblr"))return "Tumblr";if(h.includes("flickr"))return "Flickr";if(h.includes("imgur"))return "Imgur";if(h.includes("unsplash"))return "Unsplash";if(h.includes("pexels"))return "Pexels";return "Direct image / website";}
async function fetchSafe(raw:string,kind:"page"|"image"|"video",max:number){let u=checked(raw,kind);for(let i=0;i<5;i++){const r=await fetch(u,{redirect:"manual",headers:{"User-Agent":"Mozilla/5.0 (compatible; MyWorldMediaPreview/1.0)","Accept":"text/html,image/avif,image/webp,image/png,image/jpeg,*/*;q=0.7"}});if([301,302,303,307,308].includes(r.status)){const loc=r.headers.get("location");if(!loc)throw new Error("The source returned an invalid redirect.");u=checked(new URL(loc,u).toString(),kind);continue;}if(!r.ok)throw new Error("The public link could not be fetched (HTTP "+r.status+"). It may be private or block automated previews.");const len=Number(r.headers.get("content-length")||0);if(len>max)throw new Error("The linked content is too large to preview.");return {response:r,url:u};}throw new Error("Too many redirects from the source.");}
function decode(s:string){return s.replace(/&amp;/g,"&").replace(/&#x2F;/gi,"/").replace(/\\u002F/g,"/").replace(/\\\//g,"/").replace(/&quot;/g,'"').replace(/&#39;/g,"'");}
function extract(html:string,base:URL){const out:string[]=[];const add=(raw:string)=>{try{const value=decode(raw.trim()).replace(/\\u0026/g,"&").replace(/\\\//g,"/");const u=new URL(value,base);if(u.protocol==="https:"&&!u.username&&!u.password&&!out.includes(u.toString())){checked(u.toString(),"image");out.push(u.toString());}}catch{}};const metas=/<meta\b[^>]*>/gi;for(const m of html.matchAll(metas)){const tag=m[0];if(/(?:og:image|twitter:image)/i.test(tag)){const c=tag.match(/content=["']([^"']+)["']/i);if(c)add(c[1]);}}const imgs=/<img\b[^>]*>/gi;for(const m of html.matchAll(imgs)){const tag=m[0];const attrs=/\b(?:src|data-src|data-original|data-lazy-src)=["']([^"']+)["']/gi;for(const a of tag.matchAll(attrs))add(a[1]);const set=tag.match(/srcset=["']([^"']+)["']/i);if(set)for(const part of set[1].split(","))add(part.trim().split(/\s+/)[0]);}const decoded=decode(html).replace(/\\u002F/gi,"/").replace(/\\\//g,"/").replace(/\\u003A/gi,":").replace(/\\u0026/gi,"&");const urls=decoded.match(/https?:[^\s"'<>\\]+/gi)||[];for(const raw of urls)add(raw.replace(/[),;]+$/,""));return out.slice(0,60);}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL")!,key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,access=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!access)return json({error:"Sign in as the MyWorld administrator."},401);
  const db=createClient(url,key,{auth:{persistSession:false}});
  const {data:ad,error:ae}=await db.auth.getUser(access),user=ad?.user;
  if(ae||!user)return json({error:"Your session expired. Sign in again."},401);
  const isAdmin=(user.email||"").toLowerCase()===ADMIN;
  const {data:poster}=await db.from("projects_posters").select("status").eq("user_id",user.id).maybeSingle();
  const isApprovedPoster=poster?.status==="approved";
  const body=await req.json().catch(()=>({})),action=String(body.action||"");
  if(!isAdmin&&!isApprovedPoster)return json({error:"Approved PINSDOWN poster access is required."},403);
  if(action==="preview-link"){
   const source=String(body.url||"").trim();if(source.length>2048)throw new Error("The link is too long.");
   const page=checked(source,"page");let fetchedPage;try{fetchedPage=await fetchSafe(source,"page",100*1024*1024);}catch(err){if(detectSource(page)==="Telegram"&&/\/c\//.test(page.pathname))throw new Error("Telegram source detected. This /c/ link points to a private channel; MyWorld cannot access it unless the post is publicly viewable. Use a public t.me/channel/post link or paste a direct public image link.");throw err;}const {response,url:pageUrl}=fetchedPage;
   const ct=(response.headers.get("content-type")||"").split(";")[0].toLowerCase();
   if(ct.startsWith("video/")){if(!["video/mp4","video/webm","video/quicktime","video/ogg"].includes(ct))throw new Error("This direct video format is not supported.");return json({success:true,title:decode(String(body.title||"Video post")).slice(0,100),source_type:detectSource(page),source_url:pageUrl.toString(),media_type:"video",images:[{id:"0",video_url:pageUrl.toString(),alt:"Video preview"}]});}
   if(ct.startsWith("image/")){if(!["image/jpeg","image/png","image/webp","image/gif"].includes(ct))throw new Error("This direct image format is not supported.");const bytes=new Uint8Array(await response.arrayBuffer());if(!bytes.length||bytes.length>8*1024*1024)throw new Error("The direct image must be under 8 MB.");const bucket=db.storage.from("projects-previews"),ext=ct==="image/png"?"png":ct==="image/webp"?"webp":ct==="image/gif"?"gif":"jpg",path="preview-cache/"+user.id+"/"+crypto.randomUUID()+"/0."+ext,up=await bucket.upload(path,bytes,{contentType:ct,upsert:true});if(up.error)throw up.error;const previewUrl=bucket.getPublicUrl(path).data.publicUrl;return json({success:true,title:decode(String(body.title||"Social media image")).slice(0,100),source_type:detectSource(pageUrl),source_url:pageUrl.toString(),found:1,loaded:1,images:[{id:"0",source_image_url:pageUrl.toString(),preview_url:previewUrl,alt:"Image 1"}]});}
   if(!ct.includes("text/html"))throw new Error("Paste a public social post or direct image link.");
   const html=await response.text();if(html.length>5*1024*1024)throw new Error("The page is too large to inspect.");
   const titleMatch=html.match(/<meta[^>]+(?:property|name)=["']og:title["'][^>]+content=["']([^"']+)["']/i)||html.match(/<title[^>]*>([^<]+)<\/title>/i);
   const candidates=extract(html,pageUrl);if(!candidates.length)throw new Error("This page did not expose previewable public images. The platform may require login or load images dynamically. Try a direct public image link or another public post.");
   const previewBucket=db.storage.from("projects-previews"),images=[];let previewTotal=0;const previewId=crypto.randomUUID();
   for(let i=0;i<Math.min(candidates.length,40);i++){try{const imageUrl=candidates[i];const {response:imageResponse}=await fetchSafe(imageUrl,"image",8*1024*1024);const type=(imageResponse.headers.get("content-type")||"").split(";")[0].toLowerCase();if(!["image/jpeg","image/png","image/webp","image/gif"].includes(type))continue;const bytes=new Uint8Array(await imageResponse.arrayBuffer());if(!bytes.length||bytes.length>8*1024*1024)continue;previewTotal+=bytes.length;if(previewTotal>60*1024*1024)break;const ext=type==="image/png"?"png":type==="image/webp"?"webp":type==="image/gif"?"gif":"jpg",path="preview-cache/"+user.id+"/"+previewId+"/"+i+"."+ext;const uploaded=await previewBucket.upload(path,bytes,{contentType:type,upsert:true});if(uploaded.error)continue;const previewUrl=previewBucket.getPublicUrl(path).data.publicUrl;images.push({id:String(i),source_image_url:imageUrl,preview_url:previewUrl,alt:"Image "+(i+1)});}catch(err){console.warn("Image preview skipped",i,err instanceof Error?err.message:err);}}
   if(!images.length)throw new Error("We found image links, but Pinterest or the source server blocked downloading the image files. Try a public post link or a direct image link.");
   return json({success:true,title:decode(String(body.title||titleMatch?.[1]||"Social media import")).slice(0,100),source_type:detectSource(page),source_url:pageUrl.toString(),images,found:candidates.length,loaded:images.length,failed:candidates.length-images.length});
  }
  if(action==="publish-link"){
   if(!isApprovedPoster&&!isAdmin)return json({error:"Approved poster access is required."},403);
   const source=String(body.source_url||"").trim(),sourceUrl=checked(source,"page");
   const selected=Array.isArray(body.selected)?body.selected.slice(0,20):[];
   const title=String(body.title||"").trim().slice(0,100),category=String(body.category||"").trim().slice(0,60);
   const description=String(body.description||"").trim().slice(0,1000),paid=Boolean(body.is_paid),price=paid?Math.round(Number(body.price_kobo)||0):0;
   if(!title||!category)throw new Error("Enter a collection title and category.");
   if(paid&&price<10000)throw new Error("Enter a download price of at least ₦100.");
   if(!selected.length)throw new Error("Select at least one preview image.");
   const postId=crypto.randomUUID(),media=[],mediaBucket=db.storage.from("projects-media"),previewBucket=db.storage.from("projects-previews");let total=0;
   for(let i=0;i<selected.length;i++){
    const item=selected[i],imageUrl=String(typeof item==="string"?item:item?.url||""),kind=item?.kind==="video"?"video":"image";checked(imageUrl,kind);
    const {response}=await fetchSafe(imageUrl,kind,kind==="video"?100*1024*1024:12*1024*1024);
    const type=(response.headers.get("content-type")||"").split(";")[0].toLowerCase();
    const isVideo=type.startsWith("video/");
    if(isVideo){
     if(!["video/mp4","video/webm","video/quicktime","video/ogg"].includes(type))continue;
     const bytes=new Uint8Array(await response.arrayBuffer());if(!bytes.length||bytes.length>100*1024*1024)continue;
     total+=bytes.length;if(total>500*1024*1024)throw new Error("Selected media exceeds the 500 MB publishing limit.");
     const ext=type==="video/webm"?"webm":type==="video/quicktime"?"mov":type==="video/ogg"?"ogv":"mp4";
     const path=user.id+"/"+postId+"/"+crypto.randomUUID()+"."+ext;
     const up=await mediaBucket.upload(path,bytes,{contentType:type,upsert:false});if(up.error)throw up.error;
     media.push({path,name:"video-"+(media.length+1)+"."+ext,mime:type,size:bytes.length,preview_url:null,source_url:imageUrl});
     continue;
    }
    if(!["image/jpeg","image/png","image/webp","image/gif"].includes(type))continue;
    const bytes=new Uint8Array(await response.arrayBuffer());if(!bytes.length||bytes.length>12*1024*1024)continue;
    total+=bytes.length;if(total>500*1024*1024)throw new Error("Selected media exceeds the 500 MB publishing limit.");
    const ext=type==="image/png"?"png":type==="image/webp"?"webp":type==="image/gif"?"gif":"jpg";
    const path=user.id+"/"+postId+"/"+crypto.randomUUID()+"."+ext,prevPath=user.id+"/"+postId+"/"+i+".jpg";
    const up=await mediaBucket.upload(path,bytes,{contentType:type,upsert:false});if(up.error)throw up.error;
    const pv=await previewBucket.upload(prevPath,bytes,{contentType:type,upsert:false});
    const previewUrl=pv.error?null:previewBucket.getPublicUrl(prevPath).data.publicUrl;
    media.push({path,name:"image-"+(media.length+1)+"."+ext,mime:type,size:bytes.length,preview_url:previewUrl,source_url:imageUrl});
   }
   if(!media.length)throw new Error("The selected links did not return supported photo or video files.");
   const tags=[...new Set((title+" "+category+" "+description+" "+sourceUrl.hostname+" "+media.map(x=>x.name).join(" ")).toLowerCase().match(/[a-z0-9]{2,}/g)||[])].filter(x=>!["the","and","for","with","from","this","that","your","you","are","was","has","have","into","about","their","all","new","free","post","image","video","link"].includes(x)).slice(0,40);
   const post={id:postId,poster_id:user.id,title,category,description,tags,is_paid:paid,price_kobo:price,status:"published",media,preview_url:media.find(x=>x.preview_url)?.preview_url||null,published_at:new Date().toISOString()};
   const publicKey=Deno.env.get("SUPABASE_ANON_KEY")||Deno.env.get("SUPABASE_PUBLISHABLE_KEY");if(!publicKey)throw new Error("Missing Supabase public API key.");
   const userDb=createClient(url,publicKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:"Bearer "+access}}});
   const {error:pe}=await userDb.from("projects_posts").insert(post);if(pe)throw pe;
   return json({success:true,post_id:postId,count:media.length,message:"Your collection has been published."});
  }
  if(action==="save-selected"){
   if(!isAdmin)return json({error:"Administrator access only."},403);
   const source=String(body.source_url||"").trim(),sourceUrl=checked(source,"page"),selected=Array.isArray(body.selected)?body.selected.slice(0,20):[];
   if(!selected.length)throw new Error("Select at least one preview image to save.");
   const importId=crypto.randomUUID(),media=[],mediaBucket=db.storage.from("projects-media"),previewBucket=db.storage.from("projects-previews");let total=0;
   for(let i=0;i<selected.length;i++){const imageUrl=String(selected[i]||"");checked(imageUrl,"image");const {response}=await fetchSafe(imageUrl,"image",12*1024*1024);const type=(response.headers.get("content-type")||"").split(";")[0].toLowerCase();if(!["image/jpeg","image/png","image/webp","image/gif"].includes(type))continue;const bytes=new Uint8Array(await response.arrayBuffer());if(!bytes.length||bytes.length>12*1024*1024)continue;total+=bytes.length;if(total>80*1024*1024)throw new Error("Selected images exceed the 80 MB import limit.");const ext=type==="image/png"?"png":type==="image/webp"?"webp":type==="image/gif"?"gif":"jpg",path=user.id+"/"+importId+"/"+crypto.randomUUID()+"."+ext,prevPath=user.id+"/"+importId+"/"+i+"."+ext;const up=await mediaBucket.upload(path,bytes,{contentType:type,upsert:false});if(up.error)throw up.error;const pv=await previewBucket.upload(prevPath,bytes,{contentType:type,upsert:false});if(pv.error)throw pv.error;const previewUrl=previewBucket.getPublicUrl(prevPath).data.publicUrl;media.push({path,preview_path:prevPath,name:"image-"+(media.length+1)+"."+ext,mime:type,size:bytes.length,source_url:imageUrl,preview_url:previewUrl});}
   if(!media.length)throw new Error("The selected links did not return supported image files.");
   const title=String(body.title||"Social media images").slice(0,100),row={id:importId,submitted_by:user.id,source_url:sourceUrl.toString(),source_type:sourceUrl.hostname.replace(/^www\./,""),title,category:String(body.category||"Imported").slice(0,60),media,preview_url:media[0].preview_url,status:"pending_review"};
   const {error}=await db.from("projects_imports").insert(row);if(error)throw error;
   return json({success:true,import_id:importId,count:media.length,message:media.length+" selected image(s) saved to the private approval queue. Nothing is public until you approve it."});
  }
  if(action==="approve-import"){
   const id=String(body.import_id||"");const {data:item,error}=await db.from("projects_imports").select("*").eq("id",id).eq("status","pending_review").maybeSingle();if(error)throw error;if(!item)return json({error:"Import not found or already reviewed."},404);
   const postId=crypto.randomUUID(),media=[],previewBucket=db.storage.from("projects-previews"),mediaBucket=db.storage.from("projects-media");
   for(let i=0;i<(item.media||[]).length;i++){const m=item.media[i],got=await mediaBucket.download(m.path);if(got.error)throw got.error;const ext=(m.name.split(".").pop()||"jpg").replace(/[^a-z0-9]/gi,"");const path=user.id+"/"+postId+"/"+crypto.randomUUID()+"."+ext;const up=await mediaBucket.upload(path,got.data,{contentType:m.mime||"image/jpeg",upsert:false});if(up.error)throw up.error;const prevPath=user.id+"/"+postId+"/"+i+".jpg";let previewUrl=null;const prev=await previewBucket.upload(prevPath,got.data,{contentType:m.mime||"image/jpeg",upsert:true});if(!prev.error)previewUrl=previewBucket.getPublicUrl(prevPath).data.publicUrl;media.push({path,name:m.name,mime:m.mime,size:m.size,preview_url:previewUrl,source_url:m.source_url});}
   const post={id:postId,poster_id:user.id,title:String(body.title||item.title).slice(0,100),category:String(body.category||item.category).slice(0,60),description:"Imported from a public social-media link and published after administrator review.",tags:[...new Set((String(body.title||item.title)+" "+String(body.category||item.category)+" "+sourceUrl.hostname+" social media imported").toLowerCase().match(/[a-z0-9]{2,}/g)||[])].slice(0,40),is_paid:Boolean(body.is_paid),price_kobo:body.is_paid?Math.max(10000,Number(body.price_kobo)||10000):0,status:"published",media,preview_url:media.find(x=>x.preview_url)?.preview_url||null,published_at:new Date().toISOString()};
   const publicKey=Deno.env.get("SUPABASE_ANON_KEY")||Deno.env.get("SUPABASE_PUBLISHABLE_KEY");if(!publicKey)throw new Error("Missing Supabase public API key for administrator publishing.");const userDb=createClient(url,publicKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:"Bearer "+access}}});const {error:pe}=await userDb.from("projects_posts").insert(post);if(pe)throw pe;
   await db.from("projects_imports").update({status:"approved",reviewed_at:new Date().toISOString(),reviewed_by:user.id}).eq("id",id);
   return json({success:true,post_id:postId,message:"Approved and published."});
  }
  if(action==="delete-import"){
   const id=String(body.import_id||"");const {data:item,error}=await db.from("projects_imports").select("id,media").eq("id",id).eq("status","pending_review").maybeSingle();if(error)throw error;if(!item)return json({error:"Import not found or already reviewed."},404);
   const paths=(item.media||[]).map((m:any)=>m.path).filter(Boolean),previews=(item.media||[]).map((m:any)=>m.preview_path).filter(Boolean);if(paths.length)await db.storage.from("projects-media").remove(paths);if(previews.length)await db.storage.from("projects-previews").remove(previews);
   await db.from("projects_imports").update({status:"deleted",reviewed_at:new Date().toISOString(),reviewed_by:user.id,media:[]}).eq("id",id);
   return json({success:true,message:"Import deleted."});
  }
  return json({error:"Unknown import action."},400);
 }catch(e){console.error("Projects import error",e);return json({error:e instanceof Error?e.message:"Import failed."},400);}
});