/**
 * Sección «Compartimentos» del panel MDT: sugerencia de compartimentos de presión (rectas separadas por saltos) para
 * el alcance elegido, aceptarla, quitar o agregar quiebres y verlos en el visor. Lógica pura en `./compartments.ts`;
 * motor en `src/petro/pressureCompartments.ts`. Todo cambio va por `commit` (un paso de deshacer). Sin ecuaciones en
 * la interfaz (están en el módulo Ecuaciones).
 */
import { useMemo } from 'react';
import type { Interpretation } from '../../core/interpretation';
import type { PointSet } from '../../core/pointSets';
import { conversionCoefficients, unitLabel } from '../../core/units';
import { FLUID_DENSITY_RANGES, HYDROSTATIC_NORMAL_DENSITY } from '../../petro/pressure';
import type { Compartment, CompartmentMode } from '../../petro/pressureCompartments';
import { Badge, Button, IconButton, Menu, SegmentedControl, Select, Switch, ensureContrast, formatNumber, useThemeTokens, type MenuEntry } from '../../ui';
import { useProject } from '../../app/store/project';
import { useTrendsUi } from '../../app/trends/store';
import {
  MDT_MODULE_STATE_ID,
  acceptBreaksRecipe,
  addBreakRecipe,
  clearBreaksRecipe,
  readCompartmentsState,
  removeBreakRecipe,
  resolveCompartments,
  setCompartmentModeRecipe,
  setCompartmentScopeRecipe,
  setCompartmentsVisibleRecipe,
  splitCandidates,
  type ResolvedCompartments,
} from './compartments';
import { FLUID_COLOR, FLUID_LABEL, type DisplayUnit, type MdtAxisSettings, type ResolvedExcessReference } from './model';
import { TP_MDT_ZONE_COLUMN } from './tp';

const UNIT_DIGITS: Record<DisplayUnit, number> = { psi: 1, bar: 2, kPa: 0, 'kgf/cm2': 2 };
const depthText = (d: number) => formatNumber(d, { digits: 1, grouping: false });
/** Error de densidad (g/cm³) por encima del cual el compartimento se marca «poco definido». */
const LOOSE_DENSITY_SE = 0.1;
/** Pruebas por debajo de las cuales el compartimento se marca «poco definido». */
const LOOSE_MIN_N = 4;

const MODE_OPTIONS: readonly { value: CompartmentMode; label: string; title: string }[] = [
  { value: 'common', label: 'Gradiente común', title: 'Un mismo fluido en todos los compartimentos: rectas paralelas separadas por saltos de presión' },
  { value: 'independent', label: 'Por compartimento', title: 'Cada compartimento con su propio gradiente (tiende a partir de más)' },
];

const SUGGESTION_HELP =
  'La sugerencia busca dónde cortar la serie de pruebas en tramos rectos separados por saltos de presión, y agrega un quiebre solo si mejora claramente el ajuste: ante la duda, prefiere menos compartimentos. Podés quitar o agregar quiebres a mano.';

export interface CompartmentsSectionProps {
  set: PointSet;
  wellId: string;
  interp: Pick<Interpretation, 'pointSets' | 'zones' | 'moduleState'>;
  axis: MdtAxisSettings;
  excessResolved: ResolvedExcessReference;
}

export function CompartmentsSection({ set, wellId, interp, axis, excessResolved }: CompartmentsSectionProps) {
  const theme = useThemeTokens();
  const decisions = interp.pointSets[set.id];
  // Solo depende de lo que usa: el conjunto, sus decisiones, las zonas y el estado del módulo MDT (no de otros módulos).
  const mdtState = interp.moduleState?.[MDT_MODULE_STATE_ID];
  const state = useMemo(() => readCompartmentsState(mdtState === undefined ? {} : { moduleState: { [MDT_MODULE_STATE_ID]: mdtState } }), [mdtState]);
  const zones = interp.zones;
  const resolved = useMemo(() => resolveCompartments(set, decisions, zones, state, TP_MDT_ZONE_COLUMN), [set, decisions, zones, state]);
  const commit = (label: string, fn: Parameters<ReturnType<typeof useProject.getState>['commit']>[1]) => useProject.getState().commit(label, fn);

  return (
    <section className="mdt-section mdt-comp" aria-label="Compartimentos de presión" data-testid="mdt-compartments">
      <header className="mdt-section__head">
        <h3>Compartimentos</h3>
        <Switch
          checked={state.showOnViewer}
          onChange={(v) => commit(v ? 'Mostrar compartimentos en el visor' : 'Ocultar compartimentos en el visor', (p) => setCompartmentsVisibleRecipe(p, wellId, v))}
          label="Ver en el visor"
          aria-label="Ver los compartimentos en la pista de presión del visor"
        />
      </header>
      {!resolved ? (
        <p className="mdt-empty">No hay pruebas incluidas con presión y profundidad válidas.</p>
      ) : (
        <CompartmentsBody resolved={resolved} wellId={wellId} axis={axis} excessResolved={excessResolved} theme={theme} commit={commit} />
      )}
    </section>
  );
}

type CommitFn = (label: string, fn: Parameters<ReturnType<typeof useProject.getState>['commit']>[1]) => void;

function CompartmentsBody({
  resolved: r,
  wellId,
  axis,
  excessResolved,
  theme,
  commit,
}: {
  resolved: ResolvedCompartments;
  wellId: string;
  axis: MdtAxisSettings;
  excessResolved: ResolvedExcessReference;
  theme: ReturnType<typeof useThemeTokens>;
  commit: CommitFn;
}) {
  const setId = r.setId;
  const scopeKey = r.scope.key;
  const fit = r.fit;
  const unit = axis.unit;
  const [uA] = conversionCoefficients('psi', unit);
  const digits = UNIT_DIGITS[unit];
  const uLabel = unitLabel(unit);
  const pressureText = (psi: number, signed = false) =>
    Number.isFinite(psi) ? `${signed && psi > 0 ? '+' : ''}${formatNumber(psi * uA, { digits })}` : '—';
  const rhoRef = axis.axisMode === 'excess' ? excessResolved.ref.rhoRef : HYDROSTATIC_NORMAL_DENSITY;
  const single = r.single.compartments[0];
  const nComp = fit.compartments.length;
  const suggested = r.status === 'suggested';
  const fallback = suggested ? fit.breaksM : [];
  const fluidColor = (c: Compartment) => (c.fluid ? ensureContrast(FLUID_COLOR[theme.name][c.fluid], theme.color.surface, 3) : theme.color.textMuted);

  const scopeOptions = r.scopes.map((s) => ({ value: s.key, label: `${s.label} · ${s.n} ${s.n === 1 ? 'prueba' : 'pruebas'}`, disabled: s.n === 0 }));

  return (
    <>
      <div className="mdt-comp__controls">
        <Select
          size="sm"
          aria-label="Alcance de los compartimentos"
          data-testid="mdt-compartments-scope"
          value={scopeKey}
          options={scopeOptions}
          onChange={(key) => commit('Cambiar el alcance de los compartimentos', (p) => setCompartmentScopeRecipe(p, wellId, setId, key))}
        />
        <SegmentedControl
          size="sm"
          aria-label="Modo de ajuste de compartimentos"
          value={r.mode}
          options={MODE_OPTIONS}
          onChange={(m) => commit('Cambiar el modo de los compartimentos', (p) => setCompartmentModeRecipe(p, wellId, setId, scopeKey, m))}
        />
      </div>

      <div className="mdt-comp__summary num" title={SUGGESTION_HELP}>
        {suggested ? (
          <Badge tone="accent" title={SUGGESTION_HELP}>
            Sugerida
          </Badge>
        ) : (
          <Badge tone="ok" icon="check" title="Quiebres aceptados: se guardan con el proyecto">
            Aceptada
          </Badge>
        )}
        <span>
          <strong>{nComp}</strong> {nComp === 1 ? 'compartimento' : 'compartimentos'} · rms{' '}
          <strong>{pressureText(fit.rmsPsi)}</strong> {uLabel}
        </span>
        {nComp > 1 && single && Number.isFinite(single.densityGPerCm3) && (
          <span className="mdt-comp__single" title="Densidad aparente si se ajusta una sola recta a todas las pruebas del alcance">
            Una sola recta: {formatNumber(single.densityGPerCm3, { digits: 2 })} g/cm³
            {!single.fluid && (
              <Badge tone="warn" title="Con una sola recta la densidad no corresponde a ningún fluido">
                no físico
              </Badge>
            )}
          </span>
        )}
      </div>

      {r.notice && (
        <p className="mdt-comp__note" role="note">
          {r.notice}
        </p>
      )}
      {suggested && r.suggestion.atMaxBreaks && (
        <p className="mdt-comp__note" role="note">
          Llegó al máximo de quiebres: revisá si todos son saltos reales.
        </p>
      )}
      {fit.invalidBreaks.length > 0 && (
        <p className="mdt-comp__note" role="note">
          {fit.invalidBreaks.length === 1 ? 'Un quiebre guardado no se usa' : `${fit.invalidBreaks.length} quiebres guardados no se usan`} (
          {fit.invalidBreaks.map((b) => `${depthText(b.depthM)} m`).join(', ')}): dejaban un compartimento sin pruebas suficientes.
        </p>
      )}

      <ol className="mdt-comp__list">
        {fit.compartments.map((c, j) => {
          const loose = !(c.densitySeGPerCm3 <= LOOSE_DENSITY_SE) || c.n < LOOSE_MIN_N;
          const jump = j < fit.jumps.length ? fit.jumps[j]! : null;
          const breakM = fit.breaksM[j];
          const fluid = c.fluidSuggestion.fluid;
          const candidates = splitCandidates(fit, j, r.samples, rhoRef);
          const items: MenuEntry[] = [
            { type: 'label', id: 'head', label: 'Partir entre las pruebas' },
            ...candidates.map(
              (k, i): MenuEntry => ({
                id: `gap-${i}`,
                label: `${depthText(k.topM)}–${depthText(k.baseM)} m`,
                hint: `${pressureText(k.deltaExcessPsi, true)} ${uLabel}`,
                description: k.exists ? 'Ya hay un quiebre acá' : undefined,
                disabled: k.exists || (r.mode === 'independent' && (k.above < 2 || k.below < 2)),
                onSelect: () => commit('Agregar quiebre de compartimento', (p) => addBreakRecipe(p, wellId, setId, scopeKey, k.depthM, fallback)),
              }),
            ),
          ];
          return (
            <li key={`c-${j}`} className="mdt-comp__item">
              <div className="mdt-comp__row" data-testid="mdt-compartment-row" style={{ ['--mdt-comp-fluid' as string]: fluidColor(c) }}>
                <div className="mdt-zone__head">
                  <button
                    type="button"
                    className="mdt-zone__go num"
                    title="Ver el compartimento en el visor"
                    onClick={() => useTrendsUi.getState().requestRange(c.topM - 10, c.baseM + 10)}
                  >
                    {depthText(c.topM)}–{depthText(c.baseM)} m
                  </button>
                  <span className="mdt-zone__count num">n {c.n}</span>
                  <span className="shell-spacer" />
                  {fluid ? (
                    <span
                      className="mdt-fluid mdt-comp__fluid"
                      title={
                        c.fluidSuggestion.between
                          ? `Entre ${FLUID_LABEL[c.fluidSuggestion.between[0]].toLowerCase()} y ${FLUID_LABEL[c.fluidSuggestion.between[1]].toLowerCase()}`
                          : 'Fluido sugerido por la densidad'
                      }
                    >
                      <span className="mdt-dot" style={{ background: fluidColor(c) }} aria-hidden="true" />
                      {FLUID_LABEL[fluid]}
                    </span>
                  ) : (
                    <Badge tone="warn" title="La densidad de este tramo no corresponde a ningún fluido">
                      no físico
                    </Badge>
                  )}
                  {fluid && !c.fluidSuggestion.inRange && !c.fluidSuggestion.between && (
                    <Badge
                      tone="warn"
                      title={`Densidad fuera del rango típico de ${FLUID_LABEL[fluid].toLowerCase()} (${formatNumber(FLUID_DENSITY_RANGES[fluid][0], { digits: 2 })}–${formatNumber(FLUID_DENSITY_RANGES[fluid][1], { digits: 2 })} g/cm³): revisá supercarga, profundidades o si el tramo mezcla fluidos`}
                    >
                      fuera de rango
                    </Badge>
                  )}
                  {loose && (
                    <Badge tone="neutral" title="Pocas pruebas o densidad con mucho error: tomalo con cautela">
                      poco definido
                    </Badge>
                  )}
                </div>
                <div className="mdt-zone__metrics num">
                  <span title={Number.isFinite(c.gradientPsiPerFt) ? `Gradiente ${formatNumber(c.gradientPsiPerFt, { digits: 3 })} psi/ft` : 'Gradiente no definido'}>
                    ρ <strong>{formatNumber(c.densityGPerCm3, { digits: 2 })}</strong>
                    {Number.isFinite(c.densitySeGPerCm3) && <> ± {formatNumber(c.densitySeGPerCm3, { digits: 2 })}</>} g/cm³
                  </span>
                  <span className="shell-spacer" />
                  {candidates.length > 0 && (
                    <Menu
                      aria-label="Partir el compartimento"
                      items={items}
                      align="end"
                      minWidth={240}
                      trigger={(t) => (
                        <Button {...t} size="sm" variant="ghost" className="mdt-comp__split" title="Agregar un quiebre dentro de este compartimento">
                          Partir…
                        </Button>
                      )}
                    />
                  )}
                </div>
              </div>
              {jump && breakM !== undefined && (
                <div className="mdt-comp__jump num" data-testid="mdt-compartment-jump">
                  <span className="mdt-comp__jump-line" aria-hidden="true" />
                  <span title="Diferencia de presión entre las rectas de los dos compartimentos en el quiebre">
                    Salto{' '}
                    <strong>
                      {pressureText(jump.deltaPsi, true)}
                      {Number.isFinite(jump.deltaSePsi) && <> ± {pressureText(jump.deltaSePsi)}</>} {uLabel}
                    </strong>{' '}
                    · {depthText(jump.depthM)} m
                  </span>
                  <IconButton
                    size="sm"
                    icon="x"
                    label="Quitar este quiebre"
                    onClick={() => commit('Quitar quiebre de compartimento', (p) => removeBreakRecipe(p, wellId, setId, scopeKey, breakM, fallback))}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <div className="mdt-comp__actions">
        {suggested ? (
          <Button
            size="sm"
            variant="primary"
            icon="check"
            data-testid="mdt-compartments-accept"
            title="Guardar estos quiebres con el proyecto"
            onClick={() => commit('Aceptar quiebres de compartimentos', (p) => acceptBreaksRecipe(p, wellId, setId, scopeKey, r.mode, fit.breaksM))}
          >
            Aceptar quiebres
          </Button>
        ) : (
          <>
            <Button
              size="sm"
              icon="refresh"
              title="Reemplazar los quiebres guardados por la sugerencia actual"
              onClick={() => commit('Volver a sugerir compartimentos', (p) => acceptBreaksRecipe(p, wellId, setId, scopeKey, r.mode, r.suggestion.breaksM))}
            >
              Volver a sugerir
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon="trash"
              title="Borrar los quiebres guardados (vuelve a mostrarse la sugerencia sin aceptar)"
              onClick={() => commit('Borrar quiebres de compartimentos', (p) => clearBreaksRecipe(p, wellId, setId, scopeKey))}
            >
              Borrar
            </Button>
          </>
        )}
      </div>
    </>
  );
}
