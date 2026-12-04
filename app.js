async function api(action,body=null){
  const opts=body===null?{}:{
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify(body)
  };

  if(!opts.headers)opts.headers={};
  opts.headers.Accept="application/json";

  let res;

  try{
    res=await fetch(`${API}?action=${encodeURIComponent(action)}`,opts);
  }catch(err){
    throw new Error(`No se pudo conectar con api.php: ${err.message}`);
  }

  const raw=await res.text();
  const clean=raw.replace(/^\uFEFF/,"").trim();
  const contentType=res.headers.get("content-type")||"(sin Content-Type)";

  let data;

  try{
    data=JSON.parse(clean);
  }catch(err){
    const preview=clean.replace(/\s+/g," ").slice(0,500)||"(respuesta vacía)";

    console.error("[GreenTrack] Respuesta del servidor:",{
      action,
      status:res.status,
      contentType,
      response:raw
    });

    throw new Error(
      `El servidor no devolvió JSON. Acción: ${action}. HTTP ${res.status}. Tipo: ${contentType}. Respuesta: ${preview}`
    );
  }

  if(!res.ok||data.ok===false){
    throw new Error(data.error||`Error HTTP ${res.status}`);
  }

  return data;
}
