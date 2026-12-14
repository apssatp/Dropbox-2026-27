// Cloudflare Pages Functions: bind TRACKING_API to the existing Worker.
// Configure Access on the Pages custom domain. The Worker validates that app's JWT.
export async function onRequest(context) {
  if(!context.env.TRACKING_API)return new Response(JSON.stringify({error:'Bind TRACKING_API to the apss-dropbox-tracking Worker in Pages settings.'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  return context.env.TRACKING_API.fetch(context.request);
}
