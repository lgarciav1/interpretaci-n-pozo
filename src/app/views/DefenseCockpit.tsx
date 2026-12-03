/**
 * Cabina de defensa (I05): extiende el modo defensa (`F07`) con una franja de KPIs por zona alineada a las bandas del
 * visor y la pregunta de defensa activa de esa zona, en modo de solo lectura.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { sameContext } from '../../core/engine/context';
import { toEngineWell } from '../../core/engine/engine';
import { interpretationRegistry } from '../../core/engine/cutoffFilters';
import { projectedEngineCurves } from '../../core/preparation/plan';
import { registry } from '../../modules';
import { Badge, Icon, IconButton, Spinner, formatNumber } from '../../ui';
import { buildZoneDefense } from '../assistant/defenseZones';
import type { AssistantContext } from '../assistant/types';
import { effectiveWell, entryContext } from '../preparation/data';
import { selectActiveEntry, useProject } from '../store/project';
import { useResults } from '../store/results';
import { useUi } from '../store/ui';
import { useViewer } from '../store/viewer';
import { activeDefenseZoneId, buildDefenseZoneKpis, pickDefenseQuestion, stackCardTops, zoneBandGeometry } from './defenseCockpitModel';
import { useViewsUi } from './store';

const fmt = (v: number | null, digits: number) => (v !== null && Number.isFinite(v) ? formatNumber(v, { digits }) : '—');

/** Franja de KPIs alineada a las bandas de zona dentro del cuerpo del visor (solo lectura). */
export function DefenseZoneStrip() {
  const entry = useProject(selectActiveEntry);
  const { busy, result } = useResults();
  const visible = useViewer((s) => s.visible);
  const editingZoneId = useUi((s) => s.editingZoneId);

  const freshResult = !busy && result && entry && result.wellId === entry.well.id ? result : null;
  const eff = useMemo(() => (entry ? effectiveWell(entry.well, freshResult) : null), [entry, freshResult]);
  const zones = entry?.interpretation.zones ?? [];
  const kpis = useMemo(
    () => (eff ? buildDefenseZoneKpis(freshResult, zones, eff.depth.values) : { computing: true, items: [] }),
    [eff, freshResult, zones],
  );
  const activeZid = useMemo(() => activeDefenseZoneId(editingZoneId, visible, zones), [editingZoneId, visible, zones]);
  const kpisHidden = useViewsUi((s) => s.kpisHidden);

  // Alto de la franja y de la tarjeta más alta, medidos: las tarjetas se apilan sin taparse en zonas finas.
  const stripRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ h: 0, cardH: 0 });
  const shown = useMemo(() => {
    if (!visible || kpis.computing) return [];
    return kpis.items.flatMap((z) => {
      const geom = zoneBandGeometry(z, visible);
      return geom.visible && geom.heightPct >= 4 ? [{ z, geom }] : [];
    });
  }, [kpis, visible]);
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const measure = () => {
      const cards = strip.querySelectorAll<HTMLElement>('[data-testid=defense-zone-kpi]');
      let cardH = 0;
      cards.forEach((c) => (cardH = Math.max(cardH, c.offsetHeight)));
      const next = { h: strip.clientHeight, cardH };
      setBox((b) => (b.h === next.h && b.cardH === next.cardH ? b : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(strip);
    strip.querySelectorAll('[data-testid=defense-zone-kpi]').forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [shown.length, kpisHidden]);
  const GAP = 4;
  const tops = useMemo(
    () => (box.h > 0 && box.cardH > 0 ? stackCardTops(shown.map((s) => (s.geom.topPct / 100) * box.h + GAP), box.cardH, GAP, box.h) : null),
    [shown, box],
  );

  if (!entry || !eff || kpisHidden) return null;

  if (kpis.computing) {
    return (
      <div className="defense-strip" aria-live="polite" data-testid="defense-kpis-computing">
        <span className="defense-strip__pill">
          <Spinner size={12} /> Calculando sumario por zona…
        </span>
      </div>
    );
  }

  if (shown.length === 0) return null;

  return (
    <div ref={stripRef} className="defense-strip" aria-label="Indicadores por zona en pantalla" data-testid="defense-zone-strip">
      {shown.map(({ z, geom }, i) => {
        const isActive = z.zoneId === activeZid;
        const top = tops?.[i];
        return (
          <div
            key={z.zoneId}
            className={`defense-zone-kpi${isActive ? ' is-active' : ''}`}
            style={{ top: top !== undefined ? `${top}px` : `${Math.min(88, Math.max(0, geom.topPct))}%` }}
            data-testid="defense-zone-kpi"
            data-zone-id={z.zoneId}
            data-active={isActive ? '' : undefined}
          >
            <span className="defense-zone-kpi__head">
              <span className="defense-zone-kpi__swatch" style={{ background: z.color }} aria-hidden="true" />
              <span className="defense-zone-kpi__name">{z.name}</span>
            </span>
            {z.seal ? (
              <span className="defense-zone-kpi__metrics">Zona sello</span>
            ) : (
              <span className="defense-zone-kpi__metrics num">
                <span>Pay {fmt(z.netPay, 1)} m</span>
                <span>φ {fmt(z.phiPay, 3)}</span>
                <span>Sw {fmt(z.swPay, 3)}</span>
                {z.volume && (
                  <span>
                    {z.volume.label} {fmt(z.volume.value, 2)} {z.volume.unit}
                  </span>
                )}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Tarjeta de solo lectura con las preguntas de defensa de la zona activa al recorrer vistas. */
export function DefenseQuestionCard() {
  const entry = useProject(selectActiveEntry);
  const { busy, result } = useResults();
  const visible = useViewer((s) => s.visible);
  const editingZoneId = useUi((s) => s.editingZoneId);
  const [cardIdx, setCardIdx] = useState(0);
  const [collapsed, setCollapsed] = useState(false);

  const freshResult = !busy && result && entry && result.wellId === entry.well.id ? result : null;
  const eff = useMemo(() => (entry ? effectiveWell(entry.well, freshResult) : null), [entry, freshResult]);
  const zones = entry?.interpretation.zones ?? [];
  const activeZid = useMemo(() => activeDefenseZoneId(editingZoneId, visible, zones), [editingZoneId, visible, zones]);

  const activeReg = useMemo(() => {
    if (!entry || !freshResult) return registry;
    const hasCustom = !!entry.interpretation.formulas?.length || !!entry.interpretation.cutoffFilters?.some((r) => r.enabled);
    if (!hasCustom || !sameContext(freshResult.context, entryContext(entry))) return registry;
    const traceCurves = freshResult.preparation
      ? projectedEngineCurves(toEngineWell(entry.well), freshResult.preparation.plan, freshResult.preparation.artifacts)
      : entry.well.curves;
    return interpretationRegistry(registry, traceCurves, entry.interpretation, []).registry;
  }, [entry, freshResult]);

  const picked = useMemo(() => {
    if (!entry || !eff) return null;
    const context: AssistantContext = {
      zones,
      result: freshResult,
      clientResult: freshResult,
      well: eff,
      rawWell: entry.well,
      interpretation: entry.interpretation,
      registry: activeReg,
      equations: [],
      commands: [],
    };
    return pickDefenseQuestion(buildZoneDefense(context), activeZid);
  }, [entry, eff, zones, freshResult, activeReg, activeZid]);

  useEffect(() => {
    setCardIdx(0);
  }, [picked?.zoneId]);

  if (!picked || picked.cards.length === 0) return null;

  const total = picked.cards.length;
  const idx = Math.min(cardIdx, total - 1);
  const card = picked.cards[idx]!;
  const sevTone = card.severity === 'error' ? 'error' : card.severity === 'warn' ? 'warn' : 'info';
  const sevLabel = card.severity === 'error' ? 'Crítico' : card.severity === 'warn' ? 'Atención' : 'Revisar';

  return (
    <aside className={`defense-qcard${collapsed ? ' is-collapsed' : ''}`} data-testid="defense-question-card" aria-label="Pregunta de defensa de la zona">
      <header className="defense-qcard__head">
        <Badge tone={sevTone}>{sevLabel}</Badge>
        <span className="defense-qcard__scope">{picked.scopeLabel}</span>
        {total > 1 && (
          <div className="defense-qcard__nav">
            <IconButton icon="chevron-left" label="Pregunta anterior" size="sm" disabled={idx <= 0} onClick={() => setCardIdx((i) => Math.max(0, i - 1))} />
            <span className="num defense-qcard__count">{`${idx + 1}/${total}`}</span>
            <IconButton icon="chevron-right" label="Pregunta siguiente" size="sm" disabled={idx >= total - 1} onClick={() => setCardIdx((i) => Math.min(total - 1, i + 1))} />
          </div>
        )}
        <IconButton
          icon={collapsed ? 'chevron-down' : 'chevron-up'}
          label={collapsed ? 'Mostrar pregunta de defensa' : 'Ocultar pregunta de defensa'}
          size="sm"
          onClick={() => setCollapsed((c) => !c)}
        />
      </header>
      {!collapsed && (
        <div className="defense-qcard__body">
          <div className="defense-qcard__question">
            <Icon name="help" size={14} className="defense-qcard__qicon" />
            <span>{card.question}</span>
          </div>
          <p className="defense-qcard__summary">{card.summary}</p>
          {card.sources.length > 0 && <div className="defense-qcard__src">Fuente · {card.sources.join(' · ')}</div>}
        </div>
      )}
    </aside>
  );
}
