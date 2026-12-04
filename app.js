const API="api.php";
const $=(s,r=document)=>r.querySelector(s);
const $$=(s,r=document)=>[...r.querySelectorAll(s)];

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
    console.error("[GreenTrack] El servidor devolvió contenido que no es JSON",{
      action,
      status:res.status,
      contentType,
      response:raw
    });
    throw new Error(`El servidor no devolvió JSON. Acción: ${action}. HTTP ${res.status}. Tipo: ${contentType}. Respuesta: ${preview}`);
  }

  if(!res.ok||data.ok===false)throw new Error(data.error||`Error HTTP ${res.status}`);
  return data;
}

function esc(v){
  return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}

function msg(el,text,type=""){
  if(el){
    el.textContent=text;
    el.className=`message ${type}`.trim();
  }
}

function formData(form){
  return Object.fromEntries(new FormData(form).entries());
}

function today(){
  return new Date().toISOString().slice(0,10);
}

function uniqueSpecies(items){
  const found=new Map();

  (Array.isArray(items)?items:[]).forEach(sp=>{
    if(!sp || sp.id_especie===undefined || !sp.nombre_especie)return;

    const key=String(sp.nombre_especie)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g,"")
      .trim()
      .toLocaleLowerCase("es");

    if(!found.has(key))found.set(key,sp);
  });

  return [...found.values()];
}

// Llena el selector de especies sin depender de que existan cultivos registrados.
function fillSpeciesSelects(items){
  const selects=$$(".species-select");
  const list=uniqueSpecies(items);

  selects.forEach(sel=>{
    const previous=sel.value;

    sel.replaceChildren(new Option("Selecciona una especie",""));

    list.forEach(sp=>{
      if(sp && sp.id_especie!==undefined && sp.nombre_especie){
        sel.add(new Option(String(sp.nombre_especie),String(sp.id_especie)));
      }
    });

    if(previous && [...sel.options].some(opt=>opt.value===previous)){
      sel.value=previous;
    }

    if(list.length===0){
      sel.replaceChildren(new Option("No hay especies en el catálogo",""));
      sel.disabled=true;
    }else{
      sel.disabled=false;
    }
  });
}

function fillPlantSelects(items){
  const list=Array.isArray(items)?items:[];

  $$(".plant-select").forEach(sel=>{
    const previous=sel.value;

    sel.replaceChildren(new Option(
      list.length?"Selecciona un cultivo":"Primero registra una planta en Identidad y siembra",
      ""
    ));

    list.forEach(plant=>{
      if(plant && plant.id_cultivo!==undefined){
        sel.add(new Option(
          `${plant.nombre_planta||plant.nombre_especie||"Cultivo"} · #${plant.id_cultivo}`,
          String(plant.id_cultivo)
        ));
      }
    });

    if(previous && [...sel.options].some(opt=>opt.value===previous)){
      sel.value=previous;
    }

    sel.disabled=list.length===0;
  });
}

async function homePage(){
  const login=$("#login-form");

  login?.addEventListener("submit",async e=>{
    e.preventDefault();
    const m=$("#login-message");
    msg(m,"Validando…");

    try{
      await api("login",{clave:$("#clave").value.trim()});
      location.href="panel.html";
    }catch(err){
      msg(m,err.message,"error");
    }
  });

  const group=$("#filter-group");
  const cycle=$("#filter-cycle");

  async function load(){
    msg($("#public-message"),"Cargando macetas…");

    try{
      const d=await api("public_dashboard",{
        grupo:group.value,
        ciclo_escolar:cycle.value
      });

      const rows=d.cultivos||[];

      $("#public-table").innerHTML=rows.length?rows.map(c=>`
        <tr>
          <td><strong>${esc(c.id_cultivo)}</strong></td>
          <td>Grupo ${esc(c.grupo)} · Eq. ${esc(c.numero_equipo)}</td>
          <td>${esc(c.nombre_planta||"Sin apodo")}</td>
          <td>${esc(c.nombre_especie||"Sin especie")}</td>
          <td>${esc(c.fecha_siembra||"Pendiente")}</td>
          <td>${esc(c.estado_actual||"Sin estado")}</td>
          <td>${c.altura_cm===null?"Sin medición":esc(c.altura_cm)+" cm"}</td>
          <td>${esc(c.fecha_cosecha||"—")}</td>
        </tr>
      `).join(""):'<tr><td colspan="8">No hay cultivos para este filtro.</td></tr>';

      $("#public-count").textContent=`${rows.length} maceta(s)`;

      if(!group.dataset.loaded){
        [...new Set((d.filtros||{}).grupos||[])].forEach(v=>group.add(new Option(v,v)));
        [...new Set((d.filtros||{}).ciclos||[])].forEach(v=>cycle.add(new Option(v,v)));
        group.dataset.loaded="1";
      }

      msg($("#public-message"),"Tablero actualizado.","success");

    }catch(err){
      msg($("#public-message"),err.message,"error");
      $("#public-table").innerHTML='<tr><td colspan="8">No fue posible cargar el tablero.</td></tr>';
    }
  }

  $("#public-refresh")?.addEventListener("click",load);
  group?.addEventListener("change",load);
  cycle?.addEventListener("change",load);
  load();
}

async function teamPage(){

  try{
    const info=await api("team");
    $("#team-label").textContent=`Equipo ${info.team.numero_equipo} · Grupo ${info.team.grupo} · ${info.team.ciclo_escolar}`;
  }catch{
    location.replace("index.html");
    return;
  }

  $("#logout").addEventListener("click",async()=>{
    try{
      await api("logout");
    }finally{
      location.href="index.html";
    }
  });

  $("#refresh-team").addEventListener("click",load);

  let plants=[];
  let species=[];

  function speciesArtwork(name){
    const normalized=String(name||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();

    if(normalized.includes("maiz")){
      return `<svg class="species-art" viewBox="0 0 120 100" role="img" aria-label="Ilustración de maíz">
        <defs>
          <linearGradient id="cornGold" x1="0" y1="0" x2="1" y2="1">
            <stop stop-color="#fff2a6"/>
            <stop offset=".52" stop-color="#e9b936"/>
            <stop offset="1" stop-color="#a66b16"/>
          </linearGradient>
          <linearGradient id="cornLeaf" x1="0" y1="0" x2="1" y2="1">
            <stop stop-color="#b8f49a"/>
            <stop offset="1" stop-color="#14723a"/>
          </linearGradient>
        </defs>
        <path d="M53 83C20 75 13 51 18 25C42 35 55 52 60 74Z" fill="url(#cornLeaf)"/>
        <path d="M68 82C101 66 108 41 100 16C75 29 65 49 63 74Z" fill="url(#cornLeaf)"/>
        <path d="M43 24C44 12 53 8 62 8C73 8 80 17 79 29L73 76C71 88 62 94 54 88C47 84 43 75 43 64Z" fill="url(#cornGold)" stroke="#f6d56c" stroke-width="2"/>
        <path d="M49 22L52 77M59 15L60 85M69 21L66 77" fill="none" stroke="#fff4b8" stroke-width="2" stroke-linecap="round" opacity=".8"/>
        <path d="M43 28C31 20 26 12 27 5C42 9 50 17 53 28M77 27C90 18 94 10 92 3C80 8 73 16 69 27" fill="none" stroke="#8edb75" stroke-width="3" stroke-linecap="round"/></svg>`;
    }

    if(normalized.includes("frijol")){
      return `<svg class="species-art" viewBox="0 0 120 100" role="img" aria-label="Ilustración de frijoles">
        <defs>
          <linearGradient id="beanPod" x1="0" y1="0" x2="1" y2="1">
            <stop stop-color="#c6f29a"/>
            <stop offset=".55" stop-color="#54b95c"/>
            <stop offset="1" stop-color="#176b38"/>
          </linearGradient>
          <linearGradient id="beanSeed" x1="0" y1="0" x2="1" y2="1">
            <stop stop-color="#c99a63"/>
            <stop offset="1" stop-color="#754321"/>
          </linearGradient>
        </defs>
        <path d="M16 65C29 18 77 7 103 29C91 65 48 91 16 65Z" fill="url(#beanPod)" stroke="#b8f49a" stroke-width="2"/>
        <path d="M24 62C48 50 73 37 96 29" fill="none" stroke="#e4ffd0" stroke-width="2" opacity=".7"/>
        <ellipse cx="43" cy="56" rx="9" ry="13" transform="rotate(38 43 56)" fill="url(#beanSeed)"/>
        <ellipse cx="62" cy="46" rx="9" ry="13" transform="rotate(38 62 46)" fill="url(#beanSeed)"/>
        <ellipse cx="79" cy="37" rx="8" ry="12" transform="rotate(38 79 37)" fill="url(#beanSeed)"/>
        <path d="M18 65C8 72 7 81 11 89M100 29C108 23 111 15 107 9" fill="none" stroke="#8edb75" stroke-width="3" stroke-linecap="round"/></svg>`;
    }

    return `<svg class="species-art" viewBox="0 0 120 100" role="img" aria-label="Ilustración de planta">
      <path d="M60 86V44" stroke="#9fe89a" stroke-width="5" stroke-linecap="round"/>
      <path d="M59 62C33 64 19 49 19 27C43 23 60 38 61 56Z" fill="#4cbd68"/>
      <path d="M61 49C59 25 76 10 101 12C101 38 84 53 66 57Z" fill="#9ce98a"/>
      <path d="M25 31L57 59M94 18L65 52" stroke="#e5ffdc" stroke-width="2" fill="none"/>
    </svg>`;
  }

  function renderSpecies(items){
    const target=$("#species-showcase");
    if(!target)return;

    target.innerHTML=items.length?items.map(s=>{
      const name=esc(s.nombre_especie||"Especie");
      const days=Number(s.dias_cosecha_aprox);
      const notes=esc(s.notas_cuidado||"Especie registrada en el catálogo del huerto.");

      return `<article class="species-card">
        <div class="species-art-wrap">${speciesArtwork(s.nombre_especie)}</div>
        <div class="species-copy">
          <span class="species-tag">ESPECIE REGISTRADA</span>
          <h3>${name}</h3>
          <p>${notes}</p>
          <small>${Number.isFinite(days)&&days>0?`Cosecha aproximada: ${esc(days)} días`:"Catálogo del huerto"}</small>
        </div>
      </article>`;
    }).join(""):'<div class="empty">No hay especies registradas en el catálogo.</div>';
  }

  async function load(){
    msg($("#team-status"),"Actualizando…");

    try{
      const d=await api("dashboard");
      plants=Array.isArray(d.cultivos)?d.cultivos:[];
      species=uniqueSpecies(d.especies);

      fillSpeciesSelects(species);
      fillPlantSelects(plants);
      renderSpecies(species);

      $("#total-cultivos").textContent=plants.length;

      const harvestedCount=plants.filter(
        p=>String(p.estado_actual||"").trim().toLocaleLowerCase("es")==="cosechado"
      ).length;

      $("#cosechados").textContent=harvestedCount;
      $("#en-crecimiento").textContent=plants.length-harvestedCount;

      $("#plants").innerHTML=plants.length?plants.map(p=>`
        <article class="plant-card">
          <span class="pill">${esc(p.estado_actual||"En seguimiento")}</span>
          <h3>${esc(p.nombre_planta||"Planta sin apodo")}</h3>
          <p><b>Maceta:</b> ${esc(p.id_cultivo)}</p>
          <p><b>Especie:</b> ${esc(p.nombre_especie||"Sin especie")}</p>
          <p><b>Siembra:</b> ${esc(p.fecha_siembra||"Pendiente")}</p>
          <p><b>Última altura:</b> ${p.altura_cm===null?"Sin medición":esc(p.altura_cm)+" cm"}</p>
          <p><b>Última medición:</b> ${esc(p.fecha_medicion||"—")}</p>
          <p><b>Cosecha:</b> ${esc(p.fecha_cosecha||"Pendiente")}</p>
          <button type="button" class="delete-crop" data-delete-crop="${esc(p.id_cultivo)}">Eliminar registro completo</button>
        </article>
      `).join(""):'<div class="empty">Este equipo no tiene cultivos asignados.</div>';

      $("#history-crop").value ||= plants[0]?.id_cultivo||"";

      msg($("#team-status"),"Datos actualizados correctamente.","success");
      await loadHistory();

    }catch(err){
      msg($("#team-status"),err.message,"error");
    }
  }

  async function submit(form,action){
    const m=$(".message",form);
    msg(m,"Guardando…");

    try{
      await api(action,formData(form));
      msg(m,"Registro guardado correctamente.","success");
      form.reset();

      if(form.id==="growth-form"){
        form.elements.fecha_registro.value=today();
      }

      if(form.id==="care-form"){
        form.elements.fecha_cuidado.value=today();
        toggleHarvestField();
      }

      await load();

    }catch(err){
      msg(m,err.message,"error");
    }
  }

  $("#plant-form").addEventListener("submit",async e=>{
    e.preventDefault();

    const form=e.currentTarget;
    const m=$(".message",form);

    msg(m,"Registrando cultivo…");

    try{
      await api("team_create_crop",formData(form));
      msg(m,"Cultivo creado correctamente.","success");
      form.reset();
      await load();

    }catch(err){
      msg(m,err.message,"error");
    }
  });

  $("#plants").addEventListener("click",async e=>{
    const btn=e.target.closest("[data-delete-crop]");
    if(!btn)return;

    const id=btn.dataset.deleteCrop;

    if(!confirm(`¿Eliminar completamente el cultivo #${id}, incluyendo sus mediciones y cuidados? Esta acción no se puede deshacer.`))return;

    btn.disabled=true;
    btn.textContent="Eliminando…";

    try{
      await api("delete_crop",{id_cultivo:id});
      msg($("#team-status"),"Registro completo eliminado.","success");
      await load();

    }catch(err){
      msg($("#team-status"),err.message,"error");
      btn.disabled=false;
      btn.textContent="Eliminar registro completo";
    }
  });

  $("#growth-form").addEventListener("submit",e=>{
    e.preventDefault();
    submit(e.currentTarget,"growth");
  });

  $("#care-form").addEventListener("submit",e=>{
    e.preventDefault();
    submit(e.currentTarget,"care");
  });

  const careType=$("#care-form [name=\"tipo_cuidado\"]");
  const harvestField=$("#harvest-status-field");
  const harvestStatus=$("#care-form [name=\"estado_cosecha\"]");

  function toggleHarvestField(){
    const isHarvest=careType.value==="Cosecha";
    harvestField.hidden=!isHarvest;
    harvestStatus.required=isHarvest;

    if(!isHarvest)harvestStatus.value="";
  }

  careType.addEventListener("change",toggleHarvestField);
  toggleHarvestField();

  $("#history-crop").addEventListener("change",loadHistory);

  async function loadHistory(){
    const id=$("#history-crop").value;

    if(!id){
      $("#history").innerHTML='<p class="empty">No hay cultivos para consultar.</p>';
      return;
    }

    try{
      const d=await api("history",{id_cultivo:id});
      const rows=d.historial||[];

      $("#history").innerHTML=rows.length?`
        <table>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Tipo</th>
              <th>Altura</th>
              <th>Hojas</th>
              <th>Detalles</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(r=>`
              <tr>
                <td>${esc(r.fecha)}</td>
                <td>${esc(r.tipo)}</td>
                <td>${r.altura_cm===null?"—":esc(r.altura_cm)+" cm"}</td>
                <td>${esc(r.cantidad_hojas??"—")}</td>
                <td>${esc(r.detalles||"—")}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `:'<p class="empty">Todavía no hay mediciones ni cuidados registrados para esta planta.</p>';

    }catch(err){
      $("#history").innerHTML=`<p class="message error">${esc(err.message)}</p>`;
    }
  }

  $("#growth-form").elements.fecha_registro.value=today();
  $("#care-form").elements.fecha_cuidado.value=today();

  await load();
}

async function adminPage(){
  const login=$("#teacher-login");
  const card=$("#admin-login-card");
  const content=$("#admin-content");

  login.addEventListener("submit",async e=>{
    e.preventDefault();

    const m=$(".message",login);
    msg(m,"Validando…");

    try{
      await api("teacher_login",{password:login.elements.password.value});
      card.classList.add("hidden");
      content.classList.remove("hidden");
      await loadAdmin();

    }catch(err){
      msg(m,err.message,"error");
    }
  });

  $("#teacher-logout").addEventListener("click",async()=>{
    try{
      await api("teacher_logout");
    }finally{
      location.reload();
    }
  });

  async function loadAdmin(){
    try{
      const d=await api("admin_data");

      $("#admin-species").innerHTML=(d.especies||[]).map(s=>`
        <option value="${esc(s.id_especie)}">${esc(s.nombre_especie)} (#${esc(s.id_especie)})</option>
      `).join("");

      $("#admin-teams").innerHTML=(d.equipos||[]).map(t=>`
        <option value="${esc(t.id_equipo)}">Grupo ${esc(t.grupo)} · Equipo ${esc(t.numero_equipo)} · ${esc(t.ciclo_escolar)}</option>
      `).join("");

      $("#species-list").innerHTML=(d.especies||[]).map(s=>`
        <article>
          <b>${esc(s.nombre_especie)}</b><br>
          <small>${esc(s.dias_cosecha_aprox)} días aprox.</small>
          <p>${esc(s.notas_cuidado||"Sin notas")}</p>
        </article>
      `).join("")||"Sin especies";

      $("#teams-list").innerHTML=(d.equipos||[]).map(t=>`
        <tr>
          <td>${esc(t.id_equipo)}</td>
          <td>${esc(t.ciclo_escolar)}</td>
          <td>${esc(t.grupo)}</td>
          <td>${esc(t.numero_equipo)}</td>
          <td>${esc(t.integrantes||"—")}</td>
        </tr>
      `).join("");

    }catch(err){
      msg($("#admin-login .message"),err.message,"error");
      card.classList.remove("hidden");
      content.classList.add("hidden");
    }
  }

  async function submitAdmin(form,action){
    const m=$(".message",form);
    msg(m,"Guardando…");

    try{
      await api(action,formData(form));
      msg(m,"Registro creado correctamente.","success");
      form.reset();
      await loadAdmin();

    }catch(err){
      msg(m,err.message,"error");
    }
  }

  $("#species-form").addEventListener("submit",e=>{
    e.preventDefault();
    submitAdmin(e.currentTarget,"create_species");
  });

  $("#team-form").addEventListener("submit",e=>{
    e.preventDefault();
    submitAdmin(e.currentTarget,"create_team");
  });

  $("#crop-form").addEventListener("submit",e=>{
    e.preventDefault();
    submitAdmin(e.currentTarget,"create_crop");
  });

  try{
    await api("admin_data");
    card.classList.add("hidden");
    content.classList.remove("hidden");
    await loadAdmin();
  }catch{}
}

const page=document.body.dataset.page;

if(page==="home")homePage();
if(page==="team")teamPage();
if(page==="admin")adminPage();
