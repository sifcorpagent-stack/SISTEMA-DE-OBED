const API = "api.php";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

async function api(action, body = null) {
  const options = body === null
    ? {}
    : {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      };

  const response = await fetch(
    `${API}?action=${encodeURIComponent(action)}`,
    options
  );

  const raw = await response.text();
  let data;

  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(`Respuesta inválida del servidor (HTTP ${response.status}).`);
  }

  if (!response.ok || data.ok === false) {
    throw new Error(data.error || `Error HTTP ${response.status}`);
  }

  return data;
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[character]));
}

function msg(element, text, type = "") {
  if (element) {
    element.textContent = text;
    element.className = `message ${type}`.trim();
  }
}

function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

async function homePage() {
  const login = $("#login-form");

  login?.addEventListener("submit", async event => {
    event.preventDefault();

    const message = $("#login-message");
    msg(message, "Validando…");

    try {
      await api("login", {
        clave: $("#clave").value.trim()
      });

      location.href = "panel.html";
    } catch (error) {
      msg(message, error.message, "error");
    }
  });

  const group = $("#filter-group");
  const cycle = $("#filter-cycle");

  async function load() {
    msg($("#public-message"), "Cargando macetas…");

    try {
      const data = await api("public_dashboard", {
        grupo: group.value,
        ciclo_escolar: cycle.value
      });

      const rows = data.cultivos || [];

      $("#public-table").innerHTML = rows.length
        ? rows.map(crop => `
          <tr>
            <td><strong>${esc(crop.id_cultivo)}</strong></td>
            <td>Grupo ${esc(crop.grupo)} · Eq. ${esc(crop.numero_equipo)}</td>
            <td>${esc(crop.nombre_planta || "Sin apodo")}</td>
            <td>${esc(crop.nombre_especie || "Sin especie")}</td>
            <td>${esc(crop.fecha_siembra || "Pendiente")}</td>
            <td>${esc(crop.estado_actual || "Sin estado")}</td>
            <td>${crop.altura_cm === null ? "Sin medición" : `${esc(crop.altura_cm)} cm`}</td>
            <td>${esc(crop.fecha_cosecha || "—")}</td>
          </tr>
        `).join("")
        : '<tr><td colspan="8">No hay cultivos para este filtro.</td></tr>';

      $("#public-count").textContent = `${rows.length} maceta(s)`;

      if (!group.dataset.loaded) {
        [...new Set((data.filtros || {}).grupos || [])]
          .forEach(value => group.add(new Option(value, value)));

        [...new Set((data.filtros || {}).ciclos || [])]
          .forEach(value => cycle.add(new Option(value, value)));

        group.dataset.loaded = "1";
      }

      msg($("#public-message"), "Tablero actualizado.", "success");
    } catch (error) {
      msg($("#public-message"), error.message, "error");

      $("#public-table").innerHTML =
        '<tr><td colspan="8">No fue posible cargar el tablero.</td></tr>';
    }
  }

  $("#public-refresh")?.addEventListener("click", load);
  group?.addEventListener("change", load);
  cycle?.addEventListener("change", load);

  load();
}

async function teamPage() {
  try {
    const info = await api("team");

    $("#team-label").textContent =
      `Equipo ${info.team.numero_equipo} · Grupo ${info.team.grupo} · ${info.team.ciclo_escolar}`;
  } catch {
    location.replace("index.html");
    return;
  }

  $("#logout").addEventListener("click", async () => {
    try {
      await api("logout");
    } finally {
      location.href = "index.html";
    }
  });

  $("#refresh-team").addEventListener("click", load);

  let plants = [];
  let species = [];

  function fillSpeciesSelect() {
    const select = $("#plant-form [name=id_especie]");

    if (!select) return;

    select.innerHTML =
      '<option value="">Selecciona maíz o frijol…</option>' +
      species.map(item => `
        <option value="${esc(item.id_especie)}">
          ${esc(item.nombre_especie)}
        </option>
      `).join("");

    select.disabled = species.length === 0;
  }

  function fillPlantSelects() {
    $$(".plant-select").forEach(select => {
      const previousValue = select.value;

      const placeholder = select.id === "history-crop"
        ? "Selecciona una maceta…"
        : "Primero registra una maceta en Identidad y siembra…";

      select.innerHTML =
        `<option value="">${placeholder}</option>` +
        plants.map(plant => `
          <option value="${esc(plant.id_cultivo)}">
            ${esc(plant.nombre_planta || plant.nombre_especie || "Cultivo")}
            · ${esc(plant.nombre_especie || "Sin especie")}
            · #${esc(plant.id_cultivo)}
          </option>
        `).join("");

      select.value = plants.some(
        plant => String(plant.id_cultivo) === String(previousValue)
      ) ? previousValue : "";

      select.disabled = plants.length === 0;
    });

    if (
      plants.length > 0 &&
      !plants.some(
        plant => String(plant.id_cultivo) === String($("#history-crop").value)
      )
    ) {
      $("#history-crop").value = String(plants[0].id_cultivo);
    }
  }

  async function load() {
    msg($("#team-status"), "Actualizando…");

    try {
      const data = await api("dashboard");

      plants = data.cultivos || [];
      species = data.especies || [];

      fillSpeciesSelect();
      fillPlantSelects();

      $("#total-cultivos").textContent = plants.length;

      const growing = plants.filter(plant =>
        !String(plant.estado_actual || "").toLowerCase().includes("cosech")
      ).length;

      $("#en-crecimiento").textContent = growing;
      $("#cosechados").textContent = plants.length - growing;

      $("#plants").innerHTML = plants.length
        ? plants.map(plant => `
          <article class="plant-card">
            <span class="pill">
              ${esc(plant.estado_actual || "En seguimiento")}
            </span>

            <h3>${esc(plant.nombre_planta || "Planta sin apodo")}</h3>

            <p><b>Maceta:</b> ${esc(plant.id_cultivo)}</p>
            <p><b>Especie:</b> ${esc(plant.nombre_especie || "Sin especie")}</p>
            <p><b>Siembra:</b> ${esc(plant.fecha_siembra || "Pendiente")}</p>

            <p>
              <b>Última altura:</b>
              ${plant.altura_cm === null ? "Sin medición" : `${esc(plant.altura_cm)} cm`}
            </p>

            <p>
              <b>Última medición:</b>
              ${esc(plant.fecha_medicion || "—")}
            </p>

            <p>
              <b>Cosecha:</b>
              ${esc(plant.fecha_cosecha || "Pendiente")}
            </p>
          </article>
        `).join("")
        : `
          <div class="empty">
            Este equipo todavía no tiene macetas.
            Registra una en “Identidad y siembra”.
          </div>
        `;

      msg($("#team-status"), "Datos actualizados correctamente.", "success");

      await loadHistory();
    } catch (error) {
      msg($("#team-status"), error.message, "error");
    }
  }

  async function submit(form, action) {
    const message = $(".message", form);
    msg(message, "Guardando…");

    try {
      await api(action, formData(form));

      msg(message, "Registro guardado correctamente.", "success");

      form.reset();

      if (form.id === "growth-form") {
        form.elements.fecha_registro.value = today();
      }

      if (form.id === "care-form") {
        form.elements.fecha_cuidado.value = today();
      }

      await load();
    } catch (error) {
      msg(message, error.message, "error");
    }
  }

  $("#plant-form").addEventListener("submit", event => {
    event.preventDefault();
    submit(event.currentTarget, "create_team_crop");
  });

  $("#growth-form").addEventListener("submit", event => {
    event.preventDefault();
    submit(event.currentTarget, "growth");
  });

  $("#care-form").addEventListener("submit", event => {
    event.preventDefault();
    submit(event.currentTarget, "care");
  });

  $("#history-crop").addEventListener("change", loadHistory);

  async function loadHistory() {
    const id = $("#history-crop").value;

    if (!id) {
      $("#history").innerHTML = `
        <p class="empty">
          No hay macetas para consultar.
          Registra una en Identidad y siembra.
        </p>
      `;
      return;
    }

    try {
      const data = await api("history", {
        id_cultivo: id
      });

      const rows = data.historial || [];

      $("#history").innerHTML = rows.length
        ? `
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
              ${rows.map(row => `
                <tr>
                  <td>${esc(row.fecha)}</td>
                  <td>${esc(row.tipo)}</td>
                  <td>
                    ${row.altura_cm === null ? "—" : `${esc(row.altura_cm)} cm`}
                  </td>
                  <td>${esc(row.cantidad_hojas ?? "—")}</td>
                  <td>${esc(row.detalles || "—")}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        `
        : `
          <p class="empty">
            Todavía no hay mediciones ni cuidados registrados para esta planta.
          </p>
        `;
    } catch (error) {
      $("#history").innerHTML =
        `<p class="message error">${esc(error.message)}</p>`;
    }
  }

  $("#growth-form").elements.fecha_registro.value = today();
  $("#care-form").elements.fecha_cuidado.value = today();

  await load();
}

async function adminPage() {
  const login = $("#teacher-login");
  const card = $("#admin-login-card");
  const content = $("#admin-content");

  login.addEventListener("submit", async event => {
    event.preventDefault();

    const message = $(".message", login);
    msg(message, "Validando…");

    try {
      await api("teacher_login", {
        password: login.elements.password.value
      });

      card.classList.add("hidden");
      content.classList.remove("hidden");

      await loadAdmin();
    } catch (error) {
      msg(message, error.message, "error");
    }
  });

  $("#teacher-logout").addEventListener("click", async () => {
    try {
      await api("teacher_logout");
    } finally {
      location.reload();
    }
  });

  async function loadAdmin() {
    try {
      const data = await api("admin_data");

      $("#admin-species").innerHTML = (data.especies || [])
        .map(species => `
          <option value="${esc(species.id_especie)}">
            ${esc(species.nombre_especie)} (#${esc(species.id_especie)})
          </option>
        `).join("");

      $("#admin-teams").innerHTML = (data.equipos || [])
        .map(team => `
          <option value="${esc(team.id_equipo)}">
            Grupo ${esc(team.grupo)}
            · Equipo ${esc(team.numero_equipo)}
            · ${esc(team.ciclo_escolar)}
          </option>
        `).join("");

      $("#species-list").innerHTML = (data.especies || [])
        .map(species => `
          <article>
            <b>${esc(species.nombre_especie)}</b>
            <br>
            <small>${esc(species.dias_cosecha_aprox)} días aprox.</small>
            <p>${esc(species.notas_cuidado || "Sin notas")}</p>
          </article>
        `).join("") || "Sin especies";

      $("#teams-list").innerHTML = (data.equipos || [])
        .map(team => `
          <tr>
            <td>${esc(team.id_equipo)}</td>
            <td>${esc(team.ciclo_escolar)}</td>
            <td>${esc(team.grupo)}</td>
            <td>${esc(team.numero_equipo)}</td>
            <td>${esc(team.integrantes || "—")}</td>
          </tr>
        `).join("");
    } catch (error) {
      msg($("#admin-login .message"), error.message, "error");

      card.classList.remove("hidden");
      content.classList.add("hidden");
    }
  }

  async function submitAdmin(form, action) {
    const message = $(".message", form);
    msg(message, "Guardando…");

    try {
      await api(action, formData(form));

      msg(message, "Registro creado correctamente.", "success");

      form.reset();

      await loadAdmin();
    } catch (error) {
      msg(message, error.message, "error");
    }
  }

  $("#species-form").addEventListener("submit", event => {
    event.preventDefault();
    submitAdmin(event.currentTarget, "create_species");
  });

  $("#team-form").addEventListener("submit", event => {
    event.preventDefault();
    submitAdmin(event.currentTarget, "create_team");
  });

  $("#crop-form").addEventListener("submit", event => {
    event.preventDefault();
    submitAdmin(event.currentTarget, "create_crop");
  });

  try {
    await api("admin_data");

    card.classList.add("hidden");
    content.classList.remove("hidden");

    await loadAdmin();
  } catch {
    // El formulario docente permanece visible hasta iniciar sesión.
  }
}

const page = document.body.dataset.page;

if (page === "home") homePage();
if (page === "team") teamPage();
if (page === "admin") adminPage();
