Deno.serve(async req=>{
 const key=Deno.env.get('CRON_SECRET')
 if(!key||req.method!=='POST'||req.headers.get('authorization')!=='Bearer '+key)return new Response(null,{status:401})
 const res=await fetch(Deno.env.get('INFINITY_CRM_API_URL')!.replace(/\/v1\/?$/,'')+'/dispatch',{method:'POST',headers:{Authorization:'Bearer '+key}})
 return new Response(await res.text(),{status:res.status})
})
