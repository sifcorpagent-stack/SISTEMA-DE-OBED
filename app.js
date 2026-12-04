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
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[char]));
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

/* =========================================================
   PÁGINA PRINCIPAL
========================================================= */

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
                        <td>${crop.altura_cm === null
                            ? "Sin medición"
                            : esc(crop.altura_cm) + " cm"
                        }</td>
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

    await load();
}

/* =========================================================
   PANEL DEL EQUIPO
========================================================= */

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

    /* Ilustraciones realistas en SVG para las especies. */
    function speciesArtwork(name) {
        const normalized = String(name || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase();

        if (normalized.includes("maiz")) {
            return `
                <svg class="species-art" viewBox="0 0 120 100"
                    role="img" aria-label="Ilustración de maíz">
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

                    <path d="M53 83C20 75 13 51 18 25C42 35 55 52 60 74Z"
                        fill="url(#cornLeaf)"/>

                    <path d="M68 82C101 66 108 41 100 16C75 29 65 49 63 74Z"
                        fill="url(#cornLeaf)"/>

                    <path d="M43 24C44 12 53 8 62 8C73 8 80 17 79 29L73 76C71 88 62 94 54 88C47 84 43 75 43 64Z"
                        fill="url(#cornGold)" stroke="#f6d56c" stroke-width="2"/>

                    <path d="M49 22L52 77M59 15L60 85M69 21L66 77"
                        fill="none" stroke="#fff4b8" stroke-width="2"
                        stroke-linecap="round" opacity=".8"/>

                    <path d="M43 28C31 20 26 12 27 5C42 9 50 17 53 28M77 27C90 18 94 10 92 3C80 8 73 16 69 27"
                        fill="none" stroke="#8edb75" stroke-width="3"
                        stroke-linecap="round"/>
                </svg>
            `;
        }

        if (normalized.includes("frijol")) {
            return `
                <svg class="species-art" viewBox="0 0 120 100"
                    role="img" aria-label="Ilustración de frijoles">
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

                    <path d="M16 65C29 18 77 7 103 29C91 65 48 91 16 65Z"
                        fill="url(#beanPod)" stroke="#b8f49a" stroke-width="2"/>

                    <path d="M24 62C48 50 73 37 96 29"
                        fill="none" stroke="#e4ffd0" stroke-width="2" opacity=".7"/>

                    <ellipse cx="43" cy="56" rx="9" ry="13"
                        transform="rotate(38 43 56)" fill="url(#beanSeed)"/>

                    <ellipse cx="62" cy="46" rx="9" ry="13"
                        transform="rotate(38 62 46)" fill="url(#beanSeed)"/>

                    <ellipse cx="79" cy="37" rx="8" ry="12"
                        transform="rotate(38 79 37)" fill="url(#beanSeed)"/>

                    <path d="M18 65C8 72 7 81 11 89M100 29C108 23 111 15 107 9"
                        fill="none" stroke="#8edb75" stroke-width="3"
                        stroke-linecap="round"/>
                </svg>
            `;
        }

        return `
            <svg class="species-art" viewBox="0 0 120 100"
                role="img" aria-label="Ilustración de planta">
                <path d="M60 86V44" stroke="#9fe89a" stroke-width="5"
                    stroke-linecap="round"/>
                <path d="M59 62C33 64 19 49 19 27C43 23 60 38 61 56Z"
                    fill="#4cbd68"/>
                <path d="M61 49C59 25 76 10 101 12C101 38 84 53 66 57Z"
                    fill="#9ce98a"/>
                <path d="M25 31L57 59M94 18L65 52"
                    stroke="#e5ffdc" stroke-width="2" fill="none"/>
            </svg>
        `;
    }

    /* Mostrar el catálogo general de especies. */
    function renderSpecies(items) {
        const target = $("#species-showcase");

        if (!target) return;

        target.innerHTML = items.length
            ? items.map(speciesItem => {
                const name = esc(speciesItem.nombre_especie || "Especie");
                const days = Number(speciesItem.dias_cosecha_aprox);
                const notes = esc(
                    speciesItem.notas_cuidado ||
                    "Especie registrada en el catálogo del huerto."
                );

                return `
                    <article class="species-card">
                        <div class="species-art-wrap">
                            ${speciesArtwork(speciesItem.nombre_especie)}
                        </div>

                        <div class="species-copy">
                            <span class="species-tag">ESPECIE REGISTRADA</span>
                            <h3>${name}</h3>
                            <p>${notes}</p>
                            <small>
                                ${Number.isFinite(days) && days > 0
                                    ? `Cosecha aproximada: ${esc(days)} días`
                                    : "Catálogo del huerto"
                                }
                            </small>
                        </div>
                    </article>
                `;
            }).join("")
            : '<div class="empty">No hay especies registradas en el catálogo.</div>';
    }

    async function load() {
        msg($("#team-status"), "Actualizando…");

        try {
            const data = await api("dashboard");

            plants = data.cultivos || [];
            species = data.especies || [];

            renderSpecies(species);

            $("#total-cultivos").textContent = plants.length;

            $("#en-crecimiento").textContent = plants.filter(plant =>
                !String(plant.estado_actual || "")
                    .toLowerCase()
                    .includes("cosech")
            ).length;

            $("#cosechados").textContent =
                plants.length - Number($("#en-crecimiento").textContent);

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
                            ${plant.altura_cm === null
                                ? "Sin medición"
                                : esc(plant.altura_cm) + " cm"
                            }
                        </p>
                        <p><b>Última medición:</b> ${esc(plant.fecha_medicion || "—")}</p>
                        <p><b>Cosecha:</b> ${esc(plant.fecha_cosecha || "Pendiente")}</p>
                    </article>
                `).join("")
                : '<div class="empty">Este equipo no tiene cultivos asignados.</div>';

            /* Mantener sincronizados los selectores de cultivos. */
            $$(".plant-select").forEach(select => {
                const previousValue = select.value;

                select.innerHTML = plants.map(plant => `
                    <option value="${esc(plant.id_cultivo)}">
                        ${esc(plant.nombre_planta || plant.nombre_especie || "Cultivo")}
                        · #${esc(plant.id_cultivo)}
                    </option>
                `).join("");

                if (previousValue) {
                    select.value = previousValue;
                }
            });

            $("#history-crop").value ||= plants[0]?.id_cultivo || "";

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
        submit(event.currentTarget, "update_plant");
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
            $("#history").innerHTML =
                '<p class="empty">No hay cultivos para consultar.</p>';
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
                                        ${row.altura_cm === null
                                            ? "—"
                                            : esc(row.altura_cm) + " cm"
                                        }
                                    </td>
                                    <td>${esc(row.cantidad_hojas ?? "—")}</td>
                                    <td>${esc(row.detalles || "—")}</td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                `
                : '<p class="empty">Todavía no hay mediciones ni cuidados registrados para esta planta.</p>';

        } catch (error) {
            $("#history").innerHTML =
                `<p class="message error">${esc(error.message)}</p>`;
        }
    }

    $("#growth-form").elements.fecha_registro.value = today();
    $("#care-form").elements.fecha_cuidado.value = today();

    await load();
}

/* =========================================================
   ADMINISTRACIÓN DOCENTE
========================================================= */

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
                .map(speciesItem => `
                    <option value="${esc(speciesItem.id_especie)}">
                        ${esc(speciesItem.nombre_especie)}
                        (#${esc(speciesItem.id_especie)})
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
                .map(speciesItem => `
                    <article>
                        <b>${esc(speciesItem.nombre_especie)}</b>
                        <br>
                        <small>${esc(speciesItem.dias_cosecha_aprox)} días aprox.</small>
                        <p>${esc(speciesItem.notas_cuidado || "Sin notas")}</p>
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
        /* Se mantiene visible el formulario de acceso docente. */
    }
}

/* =========================================================
   INICIO SEGÚN LA PÁGINA
========================================================= */

const page = document.body.dataset.page;

if (page === "home") homePage();
if (page === "team") teamPage();
if (page === "admin") adminPage();
