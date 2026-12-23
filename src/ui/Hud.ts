import type { Island, StructureType, WorldState } from '../sim/types';
import { STRUCTURE_SPECS } from '../sim/types';
import { TILT_COLLAPSE_THRESHOLD_DEG, previewPlacement } from '../sim/physics';
import type { HoverPlacementInfo } from '../render/SceneManager';

export interface HudActions {
  onSelectIsland: (islandId: string) => void;
  onSelectBuildTool: (tool: StructureType | null) => void;
  onMineCrystal: (islandId: string) => void;
  onToggleWeather: () => void;
  onToggleMute: () => void;
  onSaveNow: () => void;
  onExportJSON: () => void;
  onImportJSON: () => void;
  onResetWorld: () => void;
}

export class HudController {
  private root: HTMLElement;
  private actions: HudActions;
  private activeBuildTool: StructureType | null = null;
  private hoverInfo: HoverPlacementInfo | null = null;
  private muted = false;
  private chronicleCollapsed = false;
  private toastEl: HTMLElement;
  private toastTimer: number | null = null;

  constructor(root: HTMLElement, actions: HudActions) {
    this.root = root;
    this.actions = actions;
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'toast';
    document.body.appendChild(this.toastEl);
  }

  public setBuildTool(tool: StructureType | null): void {
    this.activeBuildTool = tool;
  }

  public setHoverInfo(info: HoverPlacementInfo | null): void {
    this.hoverInfo = info;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
  }

  public showToast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('visible');
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('visible');
    }, 2800);
  }

  public render(world: WorldState): void {
    const surviving = world.islands.filter((i) => i.status === 'floating').length;
    const total = world.islands.length;
    const selected: Island | undefined =
      world.islands.find((i) => i.id === world.selectedIslandId) ?? world.islands[0];

    const topHtml = `
      <div class="glass top-bar">
        <div class="brand">
          <div>
            <div class="brand-title">The Shattered Sky-Isles</div>
            <div class="brand-era">${world.era} · Day ${Math.floor(world.day)}</div>
          </div>
        </div>
        <div class="stats-row">
          <span class="stat-pill gold" id="stat-gold">Gold: ${Math.floor(world.gold)}</span>
          <span class="stat-pill cyan" id="stat-aether">Aether: ${Math.floor(world.aether)}</span>
          <span class="stat-pill" id="stat-isles">Isles: ${surviving}/${total}</span>
          <span class="stat-pill ${world.totalSnappedChains > 0 ? 'danger' : ''}" id="stat-chains">Snapped Chains: ${world.totalSnappedChains}</span>
        </div>
        <div class="top-actions">
          <button class="btn" data-act="weather">${world.weather === 'golden' ? 'Golden Hour' : 'Aether Storm'}</button>
          <button class="btn" data-act="mute">${this.muted ? 'Sound: Off' : 'Sound: On'}</button>
          <button class="btn primary" data-act="save">Save</button>
          <button class="btn" data-act="export">Export JSON</button>
          <button class="btn" data-act="import">Import</button>
          <button class="btn danger" data-act="reset">New Sky</button>
        </div>
      </div>
    `;

    let inspectorHtml = '';
    if (selected) {
      const chains = world.chains.filter(
        (c) => c.islandA === selected.id || c.islandB === selected.id
      );
      const islandMap = new Map(world.islands.map((i) => [i.id, i]));

      if (selected.status !== 'floating') {
        inspectorHtml = `
          <div class="glass inspector">
            <div class="inspector-header">
              <div>
                <div class="island-name">${selected.name} (Fallen)</div>
                <div class="island-title">Plunged into the abyss on Day ${selected.collapsedDay ?? '?'}</div>
              </div>
              <span class="faction-tag" style="background:rgba(239,68,68,0.25);color:#fca5a5;">COLLAPSED</span>
            </div>
            <div style="font-size:12px;color:#fca5a5;line-height:1.4;">
              Cause: ${selected.collapseReason === 'buoyancy_loss' ? 'Crystal-Core Exhaustion (Net Lift < 0t)' : 'Catastrophic Tilt Overturn (> 35°)'}.<br/>
              This collapse is irreversible. Permanent dangling iron chains scar neighboring cliffs.
            </div>
          </div>
        `;
      } else {
        const tiltPct = Math.min(100, (selected.tiltMagDeg / TILT_COLLAPSE_THRESHOLD_DEG) * 100);
        const tiltColor =
          selected.tiltMagDeg > 26 ? '#ef4444' : selected.tiltMagDeg > 15 ? '#f97316' : '#22c55e';

        const maxLift = Math.max(1, selected.crystalMax * selected.liftPerCrystal);
        const liftPct = Math.max(0, Math.min(100, (selected.netLift / (maxLift * 0.6)) * 100));
        const liftColor =
          selected.netLift < 25 ? '#ef4444' : selected.netLift < 65 ? '#f97316' : '#38bdf8';

        const crystalPct = Math.max(0, Math.min(100, (selected.crystalRemaining / selected.crystalMax) * 100));

        let previewHtml = '';
        if (this.activeBuildTool) {
          const spec = STRUCTURE_SPECS[this.activeBuildTool];
          if (this.hoverInfo && this.hoverInfo.islandId === selected.id) {
            const p = previewPlacement(
              selected,
              world.chains,
              spec.mass,
              this.hoverInfo.localX,
              this.hoverInfo.localZ
            );
            previewHtml = `
              <div class="preview-banner">
                Placing <strong>${spec.label}</strong> at (${this.hoverInfo.localX.toFixed(1)}, ${this.hoverInfo.localZ.toFixed(1)}):<br/>
                Tilt → <strong>${p.tiltMagDeg.toFixed(1)}°</strong> · Net Lift → <strong>${p.netLift.toFixed(0)}t</strong>
                ${p.collapseReason ? '<br/><strong style="color:#fca5a5;">WARNING: TRIGGERS COLLAPSE!</strong>' : ''}
              </div>
            `;
          } else {
            previewHtml = `
              <div class="preview-banner">
                Tap/click anywhere on <strong>${selected.name}</strong>'s grassy plateau to place <strong>${spec.label}</strong> (+${spec.mass}t).
              </div>
            `;
          }
        }

        const buildButtons = (Object.keys(STRUCTURE_SPECS) as StructureType[])
          .map((type) => {
            const sp = STRUCTURE_SPECS[type];
            const active = this.activeBuildTool === type ? 'active' : '';
            return `
              <button class="btn build-btn ${active}" data-build="${type}">
                <span class="build-btn-title">${sp.label}</span>
                <span class="build-btn-meta">${sp.cost}g · +${sp.mass}t</span>
              </button>
            `;
          })
          .join('');

        const chainRows = chains
          .map((c) => {
            const otherId = c.islandA === selected.id ? c.islandB : c.islandA;
            const otherName = islandMap.get(otherId)?.name ?? otherId;
            if (c.status !== 'intact') {
              return `<div class="chain-item snapped"><span>↔ ${otherName}</span><span>DANGLING SCAR</span></div>`;
            }
            const pct = Math.round(c.tension * 100);
            return `<div class="chain-item"><span>↔ ${otherName}</span><span style="color:${pct > 75 ? '#fca5a5' : pct > 50 ? '#fdba74' : '#cbd5e1'}">${pct}% tension</span></div>`;
          })
          .join('');

        inspectorHtml = `
          <div class="glass inspector">
            <div class="inspector-header">
              <div>
                <div class="island-name" id="insp-name">${selected.name}</div>
                <div class="island-title">${selected.title}</div>
              </div>
              <span class="faction-tag">${selected.faction === 'player' ? 'Crown' : selected.faction}</span>
            </div>

            <div class="gauge-block">
              <div class="gauge-label">
                <span>Net Lift Margin</span>
                <span id="insp-lift" style="color:${liftColor}">${selected.netLift.toFixed(1)}t (Mass ${selected.totalMass.toFixed(0)}t)</span>
              </div>
              <div class="gauge-track"><div class="gauge-fill" style="width:${liftPct}%;background:${liftColor};"></div></div>
            </div>

            <div class="gauge-block">
              <div class="gauge-label">
                <span>Tilt Angle (Collapse &gt; 35°)</span>
                <span id="insp-tilt" style="color:${tiltColor}">${selected.tiltMagDeg.toFixed(1)}° · CoM (${selected.comX.toFixed(1)}, ${selected.comZ.toFixed(1)})</span>
              </div>
              <div class="gauge-track"><div class="gauge-fill" style="width:${tiltPct}%;background:${tiltColor};"></div></div>
            </div>

            <div class="gauge-block">
              <div class="gauge-label">
                <span>Lift-Crystal Core</span>
                <span id="insp-crystal">${selected.crystalRemaining.toFixed(0)} / ${selected.crystalMax}</span>
              </div>
              <div class="gauge-track"><div class="gauge-fill" style="width:${crystalPct}%;background:#38bdf8;"></div></div>
            </div>

            <div style="display:flex;gap:6px;">
              <button class="btn danger" style="flex:1;" data-act="mine" data-island="${selected.id}">
                Mine Core (-10 Lift · +110g)
              </button>
              ${this.activeBuildTool ? '<button class="btn" data-act="cancel-build">Cancel</button>' : ''}
            </div>

            ${previewHtml}

            <div>
              <div style="font-size:11px;font-weight:700;color:var(--text-muted);margin-bottom:5px;text-transform:uppercase;">Build on Plateau (${selected.structures.length} built · Pop ${selected.population})</div>
              <div class="build-grid">${buildButtons}</div>
            </div>

            <div>
              <div style="font-size:11px;font-weight:700;color:var(--text-muted);margin-bottom:4px;text-transform:uppercase;">Iron Chain-Bridges</div>
              <div class="chains-list">${chainRows || '<div class="chain-item">No tethers</div>'}</div>
            </div>
          </div>
        `;
      }
    }

    const chronicleItems = world.chronicle
      .slice(0, 18)
      .map(
        (e) => `
        <div class="chronicle-item ${e.kind}" data-focus-island="${e.islandId ?? ''}">
          <div class="chronicle-day">Day ${e.day} · ${e.kind.replace('_', ' ')}</div>
          <div class="chronicle-headline">${e.headline}</div>
          <div class="chronicle-detail">${e.detail}</div>
        </div>
      `
      )
      .join('');

    const chronicleHtml = `
      <div class="glass chronicle ${this.chronicleCollapsed ? 'collapsed-mobile' : ''}">
        <div class="chronicle-header">
          <span>Era Chronicle (${world.chronicle.length})</span>
          <button class="btn" style="padding:2px 7px;font-size:10px;" data-act="toggle-chronicle">${this.chronicleCollapsed ? 'Show' : 'Hide'}</button>
        </div>
        <div class="chronicle-list" id="chronicle-list">${chronicleItems}</div>
      </div>
    `;

    const bottomChips = world.islands
      .map((isl) => {
        const cls = [
          'isle-chip',
          world.selectedIslandId === isl.id ? 'selected' : '',
          isl.status !== 'floating' ? 'collapsed' : isl.tiltMagDeg > 22 || isl.netLift < 30 ? 'danger' : ''
        ]
          .filter(Boolean)
          .join(' ');
        const suffix =
          isl.status !== 'floating'
            ? ' ✕'
            : ` ${isl.tiltMagDeg.toFixed(0)}°`;
        return `<button class="${cls}" data-select-island="${isl.id}">${isl.name}${suffix}</button>`;
      })
      .join('');

    this.root.innerHTML = `
      ${topHtml}
      <div class="mid-row">
        ${inspectorHtml}
        ${chronicleHtml}
      </div>
      <div class="glass bottom-strip">${bottomChips}</div>
    `;

    this.bindEvents();
  }

  private bindEvents(): void {
    this.root.querySelectorAll('[data-act]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const act = (el as HTMLElement).dataset.act;
        if (act === 'weather') this.actions.onToggleWeather();
        else if (act === 'mute') this.actions.onToggleMute();
        else if (act === 'save') this.actions.onSaveNow();
        else if (act === 'export') this.actions.onExportJSON();
        else if (act === 'import') this.actions.onImportJSON();
        else if (act === 'reset') this.actions.onResetWorld();
        else if (act === 'mine') {
          const id = (el as HTMLElement).dataset.island;
          if (id) this.actions.onMineCrystal(id);
        } else if (act === 'cancel-build') {
          this.actions.onSelectBuildTool(null);
        } else if (act === 'toggle-chronicle') {
          this.chronicleCollapsed = !this.chronicleCollapsed;
        }
      });
    });

    this.root.querySelectorAll('[data-build]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const type = (el as HTMLElement).dataset.build as StructureType;
        this.actions.onSelectBuildTool(this.activeBuildTool === type ? null : type);
      });
    });

    this.root.querySelectorAll('[data-select-island]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const id = (el as HTMLElement).dataset.selectIsland;
        if (id) this.actions.onSelectIsland(id);
      });
    });

    this.root.querySelectorAll('[data-focus-island]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const id = (el as HTMLElement).dataset.focusIsland;
        if (id) this.actions.onSelectIsland(id);
      });
    });
  }
}
