import{I as e,L as t,P,R,j,n,t as o}from"./index-CooVwIjF.js";import{n as s,t as c}from"./scene3d-BbI32CY7.js";var l=[`#f1c7a4`,`#e0a97f`,`#c28356`,`#8d5533`,`#5c341d`],u=[`#181617`,`#4a311f`,`#8c6239`,`#c99b49`,`#d6d4d0`],d=[{label:`Sin cinta`,value:null},{label:`Blanca`,value:`#f4efe6`},{label:`Naranja`,value:`#e85d22`},{label:`Dorada`,value:`#e6b325`},{label:`Negra`,value:`#151820`}],f=[`#c81f2a`,`#194596`,`#147842`,`#e85d22`,`#e6b325`,`#54a8e8`,`#181b21`,`#7a2648`],p=[`#f4efe6`,`#e6b325`,`#181b21`,`#194596`,`#c81f2a`,`#147842`];function m(m,h){let g=`PG`,_=`es`,v=`youth`,y=`existing`,b=!1,x=t(_),S=R(x.startLeagueId).teams[0].id,C=x.nationalColors.primary,w=x.nationalColors.secondary,T={skinTone:l[1],hairColor:u[0],headbandColor:`#f4efe6`,shoeColor:`#f4efe6`};m.innerHTML=`
    <header class="topbar topbar-sleek">
      <div class="brand-lockup">
        <div class="brand-mark">COURT <span>HERO</span></div>
        <span class="brand-pill-tag">3D EDITION</span>
        <span class="brand-sub">14 Países · 29 Ligas · Motor 3D Mocap</span>
      </div>
    </header>

    <section class="creation-hero-banner" style="--hero-bg: url('${n}')">
      <div class="creation-hero-banner-inner">
        <span class="hero-kicker-badge">🏀 MODO CARRERA MUNDIAL 3D · ESTILO SCORE! HERO + NEW STAR</span>
        <h1>Desde la cantera de tu ciudad al Hall of Fame</h1>
        <p>
          Empieza a los <strong>16 años</strong> rumbo a la <strong>Noche del Draft</strong> o debuta como profesional,
          crea el <strong>equipo de tu ciudad</strong>, compite en <strong>EuroLeague + Mundial FIBA + JJOO</strong> y retírate como <strong>Entrenador o Presidente</strong>.
        </p>
      </div>
    </section>

    <main class="creation-page creation-page-modern">
      <section class="creation-hero">

        <form id="create-player-form" class="panel form-grid">
          <h2 class="panel-title" id="creation-form-title">Ficha de Promesa Sub-18 (16 años)</h2>

          <div class="field">
            <label>Etapa de inicio</label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;" id="stage-mode-toggle">
              <button type="button" class="btn btn-secondary active" data-stage-mode="youth" style="border-color:var(--accent-leather);color:var(--ink-primary);">
                Cantera Sub-18 (16 años · Draft)
              </button>
              <button type="button" class="btn btn-ghost" data-stage-mode="pro">
                Profesional Directo (18 años)
              </button>
            </div>
          </div>

          <div class="form-row-2">
            <div class="field">
              <label for="player-name">Nombre del jugador</label>
              <input id="player-name" type="text" maxlength="22" value="Álex Vega" required />
            </div>
            <div class="field">
              <label for="player-number">Dorsal</label>
              <input id="player-number" type="number" min="0" max="99" value="7" required />
            </div>
          </div>

          <div class="form-row-2" style="grid-template-columns:1fr 1fr;">
            <div class="field">
              <label for="player-country">País de origen / residencia</label>
              <select id="player-country">
                ${P.map(e=>{let t=R(e.startLeagueId);return`<option value="${e.id}" ${e.id===_?`selected`:``}>${e.flag} ${e.name} (${t.shortName})</option>`}).join(``)}
              </select>
            </div>
            <div class="field">
              <label for="player-hometown">Tu ciudad o pueblo</label>
              <input id="player-hometown" type="text" maxlength="24" list="popular-cities-list" value="${x.popularCities[0]}" placeholder="Escribe tu ciudad..." required />
              <datalist id="popular-cities-list"></datalist>
            </div>
          </div>

          <div class="field">
            <label>¿Dónde quieres debutar?</label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;" id="club-mode-toggle">
              <button type="button" class="btn btn-secondary active" data-club-mode="existing" style="border-color:var(--accent-leather);color:var(--ink-primary);">
                Club Real de la Liga
              </button>
              <button type="button" class="btn btn-ghost" data-club-mode="custom">
                Crear Equipo de mi Ciudad
              </button>
            </div>
          </div>

          <div class="field" id="existing-club-box">
            <label for="start-team" id="start-team-label">Club de inicio</label>
            <select id="start-team"></select>
          </div>

          <div id="custom-club-box" style="display:none;padding:0.75rem;border-radius:8px;background:var(--bg-arena);border:1px solid var(--border-strong);gap:0.65rem;">
            <div class="field">
              <label for="custom-club-name">Nombre de tu club local</label>
              <input id="custom-club-name" type="text" maxlength="28" value="CB ${x.popularCities[0]}" />
            </div>
            <div class="form-row-2" style="grid-template-columns:1fr 1fr;">
              <div class="field">
                <label>Color camiseta</label>
                <div class="swatch-row" id="jersey-primary-swatches">
                  ${f.map(e=>`<button type="button" class="swatch ${e===C?`active`:``}" data-jp="${e}" style="background:${e}" aria-label="Camiseta ${e}"></button>`).join(``)}
                </div>
              </div>
              <div class="field">
                <label>Color detalle</label>
                <div class="swatch-row" id="jersey-secondary-swatches">
                  ${p.map(e=>`<button type="button" class="swatch ${e===w?`active`:``}" data-js="${e}" style="background:${e}" aria-label="Detalle ${e}"></button>`).join(``)}
                </div>
              </div>
            </div>
            <p id="custom-club-hint" style="margin:0;font-size:0.78rem;color:var(--ink-secondary);"></p>
          </div>

          <div class="field">
            <label>Arquetipos Pro (selección rápida)</label>
            <div style="display:flex;gap:0.4rem;flex-wrap:wrap;" id="archetype-presets">
              <button type="button" class="btn btn-ghost arch-preset-btn" data-pos="PG" data-num="7" data-band="#f4efe6" style="font-size:0.76rem;padding:0.35rem 0.65rem;">🎯 Base Generacional (PG)</button>
              <button type="button" class="btn btn-ghost arch-preset-btn" data-pos="SG" data-num="30" data-band="#e6b325" style="font-size:0.76rem;padding:0.35rem 0.65rem;">🔥 Francotirador 6,75 (SG)</button>
              <button type="button" class="btn btn-ghost arch-preset-btn" data-pos="SF" data-num="23" data-band="#141821" style="font-size:0.76rem;padding:0.35rem 0.65rem;">⚡ Slasher Explosivo (SF)</button>
              <button type="button" class="btn btn-ghost arch-preset-btn" data-pos="PF" data-num="34" data-band="none" style="font-size:0.76rem;padding:0.35rem 0.65rem;">🛡️ 3&amp;D Total (PF)</button>
              <button type="button" class="btn btn-ghost arch-preset-btn" data-pos="C" data-num="15" data-band="none" style="font-size:0.76rem;padding:0.35rem 0.65rem;">🏛️ Pívot Dominante (C)</button>
            </div>
          </div>

          <div class="field">
            <label>Posición en pista</label>
            <div class="position-grid" id="pos-selector">
              ${[`PG`,`SG`,`SF`,`PF`,`C`].map(e=>`
                <button type="button" class="pos-btn ${e===g?`active`:``}" data-pos="${e}">
                  <strong>${e}</strong>
                  <span>${j[e].label}</span>
                </button>`).join(``)}
            </div>
            <p id="pos-desc" style="margin:0.5rem 0 0;font-size:0.84rem;color:var(--ink-secondary);"></p>
          </div>

          <div class="form-row-2" style="grid-template-columns:1fr 1fr;">
            <div class="field">
              <label>Tono de piel</label>
              <div class="swatch-row" id="skin-swatches">
                ${l.map(e=>`<button type="button" class="swatch ${e===T.skinTone?`active`:``}" data-skin="${e}" style="background:${e}" aria-label="Piel ${e}"></button>`).join(``)}
              </div>
            </div>
            <div class="field">
              <label>Color de pelo</label>
              <div class="swatch-row" id="hair-swatches">
                ${u.map(e=>`<button type="button" class="swatch ${e===T.hairColor?`active`:``}" data-hair="${e}" style="background:${e}" aria-label="Pelo ${e}"></button>`).join(``)}
              </div>
            </div>
          </div>

          <div class="field">
            <label>Cinta de cabeza</label>
            <div class="swatch-row" id="headband-swatches">
              ${d.map(e=>`
                  <button
                    type="button"
                    class="btn btn-ghost ${e.value===T.headbandColor?`active`:``}"
                    data-band="${e.value??`none`}"
                    style="${e.value===T.headbandColor?`border-color:var(--accent-leather);color:var(--ink-primary);`:``}"
                  >${e.label}</button>`).join(``)}
            </div>
          </div>

          <button type="submit" id="start-career-btn" class="btn btn-primary btn-lg">
            Firmar Primer Contrato
          </button>
        </form>
      </section>

      <aside class="panel">
        <h2 class="panel-title">Vista Previa 3D en Pista</h2>
        <div class="preview-canvas-wrap" id="preview-stage-wrap"></div>
        <div id="preview-pathway" style="margin:0.75rem 0;padding:0.65rem 0.75rem;border-radius:6px;background:var(--bg-arena);border:1px solid var(--border-subtle);font-size:0.82rem;color:var(--ink-secondary);"></div>
        <div id="preview-skills" class="meter-list"></div>
      </aside>
    </main>
  `;let E=m.querySelector(`#pos-desc`),D=m.querySelector(`#preview-skills`),O=m.querySelector(`#preview-pathway`),k=m.querySelector(`#player-name`),A=m.querySelector(`#player-number`),i=m.querySelector(`#player-country`),M=m.querySelector(`#player-hometown`),N=m.querySelector(`#popular-cities-list`),a=m.querySelector(`#existing-club-box`),F=m.querySelector(`#custom-club-box`),I=m.querySelector(`#custom-club-name`),L=m.querySelector(`#custom-club-hint`),r=m.querySelector(`#start-team-label`),z=m.querySelector(`#start-team`),B=m.querySelector(`#preview-stage-wrap`),V=e=>{let P=t(_),j=R(P.startLeagueId),n=R(P.topLeagueId);N.innerHTML=P.popularCities.map(e=>`<option value="${e}"></option>`).join(``),e&&(M.value=P.popularCities[0]??P.name,b||(I.value=`CB ${M.value}`),C=P.nationalColors.primary,w=P.nationalColors.secondary),r.textContent=`Club de inicio · ${P.flag} ${j.name}`,z.innerHTML=j.teams.map(e=>`<option value="${e.id}">${e.name} (${e.city}) · Media ${e.rating}</option>`).join(``),S=j.teams[0].id,L.textContent=`Tu club jugará como local en "Pabellón de ${M.value.trim()||`Tu Ciudad`}" dentro de ${j.name}.`;let o=P.id===`us`?`NBA · World Pro League`:`${n.shortName} → EuroLeague / NBA`;O.innerHTML=`
      <strong style="color:var(--ink-primary);">${P.flag} Ruta Profesional (${P.name}):</strong><br/>
      1. ${j.shortName} → 2. ${o}<br/>
      <span style="color:var(--accent-gold);">Selección FIBA:</span> ${P.flag} Selección de ${P.name} · Traspasos abiertos a los 14 países.
    `},H=()=>{let e=j[g];E.textContent=e.roleDesc;let t=[[`Tiro Exterior 3PT`,e.baseSkills.threePoint],[`Finalización`,e.baseSkills.finishing],[`Pase / Visión`,e.baseSkills.passing],[`Bote / Agilidad`,e.baseSkills.handling],[`Físico / Salto`,e.baseSkills.athleticism],[`Defensa`,e.baseSkills.defense]];D.innerHTML=t.map(([e,t])=>`
        <div class="meter-row">
          <span>${e}</span>
          <div class="meter-track"><div class="meter-fill ${t>=66?`good`:``}" style="width:${t}%"></div></div>
          <span class="meter-val">${t}</span>
        </div>`).join(``)};i.addEventListener(`change`,()=>{o.uiClick(),_=i.value,V(!0)}),M.addEventListener(`input`,()=>{let e=M.value.trim()||`Tu Ciudad`;b||(I.value=`CB ${e}`);let P=R(t(_).startLeagueId);L.textContent=`Tu club jugará como local en "Pabellón de ${e}" dentro de ${P.name}.`}),I.addEventListener(`input`,()=>{b=I.value.trim().length>0}),m.querySelectorAll(`#club-mode-toggle button`).forEach(e=>{e.addEventListener(`click`,()=>{o.uiClick(),y=e.dataset.clubMode,m.querySelectorAll(`#club-mode-toggle button`).forEach(e=>{let t=e.dataset.clubMode===y;e.className=t?`btn btn-secondary active`:`btn btn-ghost`,e.style.borderColor=t?`var(--accent-leather)`:``,e.style.color=t?`var(--ink-primary)`:``}),a.style.display=y===`existing`?`grid`:`none`,F.style.display=y===`custom`?`grid`:`none`})}),m.querySelectorAll(`#jersey-primary-swatches .swatch`).forEach(e=>{e.addEventListener(`click`,()=>{C=e.dataset.jp,m.querySelectorAll(`#jersey-primary-swatches .swatch`).forEach(e=>e.classList.remove(`active`)),e.classList.add(`active`)})}),m.querySelectorAll(`#jersey-secondary-swatches .swatch`).forEach(e=>{e.addEventListener(`click`,()=>{w=e.dataset.js,m.querySelectorAll(`#jersey-secondary-swatches .swatch`).forEach(e=>e.classList.remove(`active`)),e.classList.add(`active`)})}),m.querySelectorAll(`#pos-selector .pos-btn`).forEach(e=>{e.addEventListener(`click`,()=>{o.uiClick(),g=e.dataset.pos,m.querySelectorAll(`#pos-selector .pos-btn`).forEach(e=>e.classList.remove(`active`)),e.classList.add(`active`),H()})}),m.querySelectorAll(`#skin-swatches .swatch`).forEach(e=>{e.addEventListener(`click`,()=>{T.skinTone=e.dataset.skin,m.querySelectorAll(`#skin-swatches .swatch`).forEach(e=>e.classList.remove(`active`)),e.classList.add(`active`)})}),m.querySelectorAll(`#hair-swatches .swatch`).forEach(e=>{e.addEventListener(`click`,()=>{T.hairColor=e.dataset.hair,m.querySelectorAll(`#hair-swatches .swatch`).forEach(e=>e.classList.remove(`active`)),e.classList.add(`active`)})}),m.querySelectorAll(`#headband-swatches button`).forEach(e=>{e.addEventListener(`click`,()=>{T.headbandColor=e.dataset.band===`none`?null:e.dataset.band,m.querySelectorAll(`#headband-swatches button`).forEach(e=>{e.style.borderColor=``,e.style.color=``}),e.style.borderColor=`var(--accent-leather)`,e.style.color=`var(--ink-primary)`})}),z.addEventListener(`change`,()=>{S=z.value});let U=m.querySelector(`#creation-form-title`);m.querySelectorAll(`#stage-mode-toggle button`).forEach(e=>{e.addEventListener(`click`,()=>{o.uiClick(),v=e.dataset.stageMode,m.querySelectorAll(`#stage-mode-toggle button`).forEach(e=>{let t=e.dataset.stageMode===v;e.className=t?`btn btn-secondary active`:`btn btn-ghost`,e.style.borderColor=t?`var(--accent-leather)`:``,e.style.color=t?`var(--ink-primary)`:``}),U.textContent=v===`youth`?`Ficha de Promesa Sub-18 (16 años)`:`Ficha de Debutante Profesional (18 años)`})}),m.querySelector(`#create-player-form`).addEventListener(`submit`,e=>{e.preventDefault(),o.unlock(),o.whistle(),h({name:k.value,number:Number(A.value)||7,position:g,appearance:{...T},countryId:_,hometown:M.value.trim()||t(_).popularCities[0]||`Madrid`,startStage:v,useCustomClub:y===`custom`,customClubName:I.value.trim(),customPrimaryColor:C,customSecondaryColor:w,startingTeamId:S})}),m.querySelectorAll(`.arch-preset-btn`).forEach(e=>{e.addEventListener(`click`,()=>{o.uiClick();let t=e.dataset.pos;g=t,e.dataset.num&&(A.value=e.dataset.num),T.headbandColor=e.dataset.band===`none`?null:e.dataset.band??null,m.querySelectorAll(`.pos-btn`).forEach(e=>{e.classList.toggle(`active`,e.dataset.pos===t)}),m.querySelectorAll(`.arch-preset-btn`).forEach(t=>{t.style.borderColor=t===e?`var(--accent-gold)`:``,t.style.color=t===e?`var(--accent-gold)`:``}),H()})}),V(!1),H();let W=R(x.startLeagueId).teams[0],G=new c(B,{homeColor:W.primaryColor,awayColor:W.secondaryColor,homeShort:W.shortName,arenaStyle:`european`,cameraMode:`preview`}),K=0,q=!0,J=performance.now(),Y=J,X=P=>{if(!q)return;let j=Math.min(.05,Math.max(.001,(P-Y)/1e3));Y=P;let n=(P-J)/1e3,o=t(_),c=R(o.startLeagueId),l=y===`custom`?e({city:M.value.trim()||o.popularCities[0]||`Tu Ciudad`,clubName:I.value.trim()||`CB ${M.value.trim()||`Local`}`,primaryColor:C,secondaryColor:w,baseRating:64}):c.teams.find(e=>e.id===S)??c.teams[0],u={id:`preview_hero`,name:k.value||`Álex Vega`,number:Number(A.value)||7,team:`offense`,isHero:!0,pos:{x:Math.sin(n*1.1)*.55,y:6.1},vel:{x:0,y:0},targetPos:{x:0,y:6.1},z:0,vz:0,facing:Math.cos(n*1.1)>=0?1:-1,hasBall:!0,pose:`dribble`,poseTimer:0,skinTone:T.skinTone,hairColor:T.hairColor,headbandColor:T.headbandColor,jerseyColor:l.primaryColor,accentColor:l.secondaryColor,speed:3.5,cutDelay:0,skillRating:65},d=.25+Math.abs(Math.sin(n*5))*.82,f=s(`preview_hero`,{x:u.pos.x+u.facing*.45,y:u.pos.y+.12,z:d});G.render({time:n,actors:[u],ball:f,aim:null,callout:null,crowdExcitement:.25,onFireStreak:0,homeColor:l.primaryColor,awayColor:l.secondaryColor,arenaName:l.arenaName,homeShort:l.shortName,awayShort:o.id.toUpperCase(),homeScore:0,awayScore:0,quarter:1,shotClock:24,arenaStyle:v===`youth`?`neighborhood`:`european`,camera:{width:480,height:320,panX:Math.sin(n*.6)*.5,panY:0,zoom:1.08,shakeX:0,shakeY:0}},{isAiming:!1,dt:j}),K=requestAnimationFrame(X)};return K=requestAnimationFrame(X),()=>{q=!1,cancelAnimationFrame(K),G.dispose()}}export{m as renderCreationScreen};