/**
 * Barra superior minimalista del modo Quick-look:
 * marca/Inicio, indicador Quick-look, pozo activo, selector de 3 pestañas,
 * estado del motor (solo lectura), historial, carga de pozo, preferencias y retorno «App completa».
 */
import { useRef, useState } from 'react';
import {
  Badge,
  BrandMark,
  BrandName,
  Button,
  Icon,
  IconButton,
  Popover,
  SegmentedControl,
  Spinner,
  StatusDot,
  ThemeToggle,
  Tooltip,
  UiScaleToggle,
  formatNumber,
} from '../../ui';
import { openHome } from '../home/actions';
import { IS_MAC, REDO_SHORTCUT, UNDO_SHORTCUT, redoChange, undoChange } from '../shell/historyActions';
import { selectActiveEntry, useProject } from '../store/project';
import { useResults } from '../store/results';
import { useUi } from '../store/ui';
import { exitQuickLook } from './actions';
import { QUICK_LOOK_TABS, type QuickLookTab } from './model';
import { useQuickLook } from './store';

function QuickLookEngineStatus() {
  const { busy, error, result, mode } = useResults();
  const where = mode === 'worker' ? 'en un Web Worker' : mode === 'in-process' ? 'en el hilo principal (sin worker)' : '';
  const label = error
    ? 'Error del motor'
    : busy
      ? 'Calculando…'
      : result
        ? `Listo · ${formatNumber(result.stats.ms, { digits: result.stats.ms < 10 ? 1 : 0 })} ms`
        : 'Motor listo';
  return (
    <Tooltip content={error ?? `Motor de cálculo ${where}.`} placement="bottom">
      <span className="shell-engine ql-engine" role="status" data-testid="ql-engine-status">
        {busy ? <Spinner size={12} /> : <StatusDot tone={error ? 'error' : 'ok'} label={error ? 'Con error' : 'Listo'} />}
        <span className="num shell-engine__label">{label}</span>
      </span>
    </Tooltip>
  );
}

function QuickLookHistoryButtons() {
  const undoLabel = useProject((s) => s.undoLabel);
  const redoLabel = useProject((s) => s.redoLabel);
  return (
    <div className="shell-history" role="group" aria-label="Historial de cambios">
      <IconButton
        icon="undo"
        label={undoLabel ? `Deshacer: ${undoLabel}` : 'Nada para deshacer'}
        hint={UNDO_SHORTCUT}
        aria-keyshortcuts={IS_MAC ? 'Meta+Z' : 'Control+Z'}
        disabled={!undoLabel}
        onClick={undoChange}
        data-testid="ql-undo"
      />
      <IconButton
        icon="redo"
        label={redoLabel ? `Rehacer: ${redoLabel}` : 'Nada para rehacer'}
        hint={REDO_SHORTCUT}
        aria-keyshortcuts={IS_MAC ? 'Meta+Shift+Z' : 'Control+Shift+Z Control+Y'}
        disabled={!redoLabel}
        onClick={redoChange}
        data-testid="ql-redo"
      />
    </div>
  );
}

function QuickLookPreferences() {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <IconButton
        ref={anchor}
        icon="settings"
        label="Preferencias: tamaño de interfaz y tema"
        aria-haspopup="dialog"
        aria-expanded={open}
        pressed={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="ql-prefs-open"
      />
      <Popover open={open} anchorRef={anchor} onClose={() => setOpen(false)} label="Preferencias" align="end" width={248} className="shell-prefs-pop">
        <div className="shell-prefs-pop__row">
          <span className="shell-prefs-pop__label">Tamaño</span>
          <UiScaleToggle />
        </div>
        <div className="shell-prefs-pop__row">
          <span className="shell-prefs-pop__label">Tema</span>
          <ThemeToggle />
        </div>
        <p className="shell-prefs-pop__note">Se guardan en este navegador, no en el proyecto.</p>
      </Popover>
    </>
  );
}

export function QuickLookTopBar() {
  const entry = useProject(selectActiveEntry);
  const tab = useQuickLook((s) => s.tab);
  const setQl = useQuickLook((s) => s.set);
  const setUi = useUi((s) => s.set);

  return (
    <header className="shell-topbar ql-topbar" data-testid="quick-look-topbar">
      <button
        type="button"
        className="shell-brand"
        onClick={openHome}
        aria-label="Inicio"
        title="Inicio (el trabajo queda como está)"
        data-testid="ql-open-home"
      >
        <BrandMark />
        <BrandName className="shell-brand__name" />
        <span className="shell-brand__home">Inicio</span>
      </button>
      <Badge tone="accent" variant="soft" className="ql-topbar__badge">
        Quick-look
      </Badge>
      <nav className="shell-context ql-topbar__context" aria-label="Pozo activo">
        <span className="shell-context__well" title="Pozo activo">
          <Icon name="well" size={14} />
          <span className="shell-context__well-name">{entry?.well.name ?? 'Sin pozo'}</span>
        </span>
      </nav>
      <div className="ql-topbar__tabs" data-testid="ql-tab-switcher">
        <SegmentedControl<QuickLookTab>
          size="sm"
          aria-label="Módulos de Quick-look"
          value={tab}
          onChange={(next) => setQl({ tab: next })}
          options={QUICK_LOOK_TABS.map((t) => ({
            value: t.id,
            label: t.label,
            icon: t.icon,
            title: t.description,
          }))}
        />
      </div>
      <span className="shell-spacer" />
      <QuickLookEngineStatus />
      <QuickLookHistoryButtons />
      <span className="shell-topbar__divider" aria-hidden="true" />
      <div className="ql-topbar__actions">
        <Button
          size="sm"
          variant={entry ? 'ghost' : 'primary'}
          icon="upload"
          title="Cargar pozo"
          onClick={() => setUi({ loadDialog: {} })}
          data-testid="ql-load-well"
        >
          Cargar pozo
        </Button>
        {!entry && (
          <Button
            size="sm"
            variant="secondary"
            icon="table"
            title="Usar datos del TP"
            onClick={() => setUi({ loadDialog: { source: 'tp' } })}
            data-testid="ql-load-tp"
          >
            Datos del TP
          </Button>
        )}
      </div>
      <div className="shell-prefs">
        <QuickLookPreferences />
        <Button
          size="sm"
          variant="secondary"
          icon="restore-view"
          onClick={exitQuickLook}
          title="Volver a la aplicación completa (conserva tus cambios)"
          data-testid="quick-look-exit"
        >
          App completa
        </Button>
      </div>
    </header>
  );
}
