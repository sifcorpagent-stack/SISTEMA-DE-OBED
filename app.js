const API="api.php";
const $=(s,r=document)=>r.querySelector(s);
const $$=(s,r=document)=>[...r.querySelectorAll(s)];

async function api(action,body=null){
  const opts=body===null
    ?{}
    :{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(body)
    };

  const res=await fetch(`${API}?action=${encodeURIComponent(action)}`,opts);
  const raw=await res.text();
  let data;

  try{
    data=JSON.parse(raw);
  }catch{
    throw new Error(`Respuesta inválida del servidor (HTTP ${res.status}).`);
  }

  if(!res.ok||data.ok===false){
    throw new Error(data.error||`Error HTTP ${res.status}`);
  }

  return data;
}

function esc(v){
  return String(v??"").replace(/[&<>"']/g,c=>({
    "&":"&amp;",
    "<":"&lt;",
    ">":"&gt;",
    '"':"&quot;",
    "'":"&#39;"
  }[c]));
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

/* =========================================================
   PÁGINA PRINCIPAL
========================================================= */

async function homePage(){
  const login=$("#login-form");

  login?.addEventListener("submit",async e=>{
    e.preventDefault();

    const m=$("#login-message");
    msg(m,"Validando…");

    try{
      await api("login",{
        clave:$("#clave").value.trim()
      });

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

      $("#public-table").innerHTML=rows.length
        ?rows.map(c=>`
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
        `).join("")
        :'<tr><td colspan="8">No hay cultivos para este filtro.</td></tr>';

      $("#public-count").textContent=`${rows.length} maceta(s)`;

      if(!group.dataset.loaded){
        [...new Set((d.filtros||{}).grupos||[])]
          .forEach(v=>group.add(new Option(v,v)));

        [...new Set((d.filtros||{}).ciclos||[])]
          .forEach(v=>cycle.add(new Option(v,v)));

        group.dataset.loaded="1";
      }

      msg($("#public-message"),"Tablero actualizado.","success");

    }catch(err){
      msg($("#public-message"),err.message,"error");

      $("#public-table").innerHTML=
        '<tr><td colspan="8">No fue posible cargar el tablero.</td></tr>';
    }
  }

  $("#public-refresh")?.addEventListener("click",load);
  group?.addEventListener("change",load);
  cycle?.addEventListener("change",load);

  load();
}

/* =========================================================
   PANEL DEL EQUIPO
========================================================= */

async function teamPage(){

  try{
    const info=await api("team");

    $("#team-label").textContent=
      `Equipo ${info.team.numero_equipo} · Grupo ${info.team.grupo} · ${info.team.ciclo_escolar}`;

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

  const speciesFilter=$("#species-filter");
  const speciesCount=$("#species-count");

  let plants=[];
  let species=[];

  /* Llena el selector con todas las especies de la base de datos. */
  function renderSpeciesFilter(){

    if(!speciesFilter)return;

    const previous=speciesFilter.value;

    speciesFilter.innerHTML=
      '<option value="">Todos los cultivos</option>'+
      species.map(item=>`
        <option value="${esc(item.id_especie)}">
          ${esc(item.nombre_especie)}
        </option>
      `).join("");

    if(species.some(item=>String(item.id_especie)===previous)){
      speciesFilter.value=previous;
    }else{
      speciesFilter.value="";
    }
  }

  /* Filtra las macetas por la especie seleccionada. */
  function visiblePlants(){

    const selectedId=speciesFilter?.value||"";

    if(!selectedId){
      return plants;
    }

    return plants.filter(plant=>
      String(plant.id_especie)===selectedId
    );
  }

  /* Renderiza las tarjetas de cultivos según el filtro. */
  function renderPlants(){

    const selectedId=speciesFilter?.value||"";

    const selectedSpecies=species.find(item=>
      String(item.id_especie)===selectedId
    );

    const rows=visiblePlants();

    if(speciesCount){
      speciesCount.textContent=selectedId
        ?`${rows.length} maceta(s) de ${selectedSpecies?.nombre_especie||"esta especie"}`
        :`${rows.length} maceta(s) en total`;
    }

    $("#plants").innerHTML=rows.length
      ?rows.map(plant=>`
        <article class="plant-card">

          <span class="pill">
            ${esc(plant.estado_actual||"En seguimiento")}
          </span>

          <h3>
            ${esc(plant.nombre_planta||"Planta sin apodo")}
          </h3>

          <p><b>Maceta:</b> ${esc(plant.id_cultivo)}</p>

          <p><b>Especie:</b>
            ${esc(plant.nombre_especie||"Sin especie")}
          </p>

          <p><b>Siembra:</b>
            ${esc(plant.fecha_siembra||"Pendiente")}
          </p>

          <p><b>Última altura:</b>
            ${plant.altura_cm===null
              ?"Sin medición"
              :esc(plant.altura_cm)+" cm"
            }
          </p>

          <p><b>Última medición:</b>
            ${esc(plant.fecha_medicion||"—")}
          </p>

          <p><b>Cosecha:</b>
            ${esc(plant.fecha_cosecha||"Pendiente")}
          </p>

        </article>
      `).join("")
      :`<div class="empty">
          ${selectedId
            ?`Este equipo todavía no tiene macetas de ${esc(selectedSpecies?.nombre_especie||"esta especie")} asignadas.`
            :"Este equipo no tiene cultivos asignados."
          }
        </div>`;
  }

  /* Los formularios conservan acceso a todas las macetas del equipo. */
  function renderPlantSelects(){

    $$(".plant-select").forEach(select=>{

      const previous=select.value;

      const options=plants.map(plant=>`
        <option value="${esc(plant.id_cultivo)}">
          ${esc(plant.nombre_planta||plant.nombre_especie||"Cultivo")}
          · ${esc(plant.nombre_especie||"Sin especie")}
          · #${esc(plant.id_cultivo)}
        </option>
      `).join("");

      select.innerHTML=
        '<option value="">Selecciona una maceta</option>'+
        options;

      if(plants.some(plant=>
        String(plant.id_cultivo)===previous
      )){
        select.value=previous;
      }else if(plants.length){
        select.value=String(plants[0].id_cultivo);
      }
    });
  }

  async function load(){

    msg($("#team-status"),"Cargando cultivos…");

    try{

      const data=await api("dashboard");

      plants=data.cultivos||[];
      species=data.especies||[];

      renderSpeciesFilter();

      $("#total-cultivos").textContent=plants.length;

      const growing=plants.filter(plant=>
        !String(plant.estado_actual||"")
          .toLowerCase()
          .includes("cosech")
      ).length;

      $("#en-crecimiento").textContent=growing;
      $("#cosechados").textContent=plants.length-growing;

      renderPlants();
      renderPlantSelects();

      const historySelect=$("#history-crop");

      if(
        historySelect &&
        !plants.some(plant=>
          String(plant.id_cultivo)===historySelect.value
        )
      ){
        historySelect.value=plants.length
          ?String(plants[0].id_cultivo)
          :"";
      }

      msg(
        $("#team-status"),
        "Datos actualizados correctamente.",
        "success"
      );

      await loadHistory();

    }catch(error){

      msg($("#team-status"),error.message,"error");

      $("#plants").innerHTML=
        '<div class="empty">No fue posible cargar los cultivos. Revisa la conexión e inténtalo de nuevo.</div>';
    }
  }

  async function submit(form,action){

    const message=$(".message",form);
    msg(message,"Guardando…");

    try{

      await api(action,formData(form));

      msg(
        message,
        "Registro guardado correctamente.",
        "success"
      );

      form.reset();

      if(form.id==="growth-form"){
        form.elements.fecha_registro.value=today();
      }

      if(form.id==="care-form"){
        form.elements.fecha_cuidado.value=today();
      }

      await load();

    }catch(error){
      msg(message,error.message,"error");
    }
  }

  $("#plant-form").addEventListener("submit",event=>{
    event.preventDefault();
    submit(event.currentTarget,"update_plant");
  });

  $("#growth-form").addEventListener("submit",event=>{
    event.preventDefault();
    submit(event.currentTarget,"growth");
  });

  $("#care-form").addEventListener("submit",event=>{
    event.preventDefault();
    submit(event.currentTarget,"care");
  });

  $("#history-crop").addEventListener("change",loadHistory);

  /* Cambiar el filtro solo afecta las tarjetas, no los formularios. */
  speciesFilter?.addEventListener("change",renderPlants);

  async function loadHistory(){

    const id=$("#history-crop").value;

    if(!id){
      $("#history").innerHTML=
        '<p class="empty">No hay cultivos para consultar.</p>';
      return;
    }

    try{

      const data=await api("history",{
        id_cultivo:id
      });

      const rows=data.historial||[];

      $("#history").innerHTML=rows.length
        ?`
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
              ${rows.map(row=>`
                <tr>
                  <td>${esc(row.fecha)}</td>
                  <td>${esc(row.tipo)}</td>
                  <td>
                    ${row.altura_cm===null
                      ?"—"
                      :esc(row.altura_cm)+" cm"
                    }
                  </td>
                  <td>${esc(row.cantidad_hojas??"—")}</td>
                  <td>${esc(row.detalles||"—")}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        `
        :'<p class="empty">Todavía no hay mediciones ni cuidados registrados para esta planta.</p>';

    }catch(error){

      $("#history").innerHTML=
        `<p class="message error">${esc(error.message)}</p>`;
    }
  }

  $("#growth-form").elements.fecha_registro.value=today();
  $("#care-form").elements.fecha_cuidado.value=today();

  await load();
}

/* =========================================================
   ADMINISTRACIÓN DOCENTE
========================================================= */

async function adminPage(){

  const login=$("#teacher-login");
  const card=$("#admin-login-card");
  const content=$("#admin-content");

  login.addEventListener("submit",async e=>{
    e.preventDefault();

    const m=$(".message",login);
    msg(m,"Validando…");

    try{

      await api("teacher_login",{
        password:login.elements.password.value
      });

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

      $("#admin-species").innerHTML=(d.especies||[])
        .map(s=>`
          <option value="${esc(s.id_especie)}">
            ${esc(s.nombre_especie)} (#${esc(s.id_especie)})
          </option>
        `).join("");

      $("#admin-teams").innerHTML=(d.equipos||[])
        .map(t=>`
          <option value="${esc(t.id_equipo)}">
            Grupo ${esc(t.grupo)}
            · Equipo ${esc(t.numero_equipo)}
            · ${esc(t.ciclo_escolar)}
          </option>
        `).join("");

      $("#species-list").innerHTML=(d.especies||[])
        .map(s=>`
          <article>
            <b>${esc(s.nombre_especie)}</b>
            <br>
            <small>${esc(s.dias_cosecha_aprox)} días aprox.</small>
            <p>${esc(s.notas_cuidado||"Sin notas")}</p>
          </article>
        `).join("")||"Sin especies";

      $("#teams-list").innerHTML=(d.equipos||[])
        .map(t=>`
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

/* =========================================================
   INICIO SEGÚN LA PÁGINA
========================================================= */

const page=document.body.dataset.page;

if(page==="home")homePage();
if(page==="team")teamPage();
if(page==="admin")adminPage();
