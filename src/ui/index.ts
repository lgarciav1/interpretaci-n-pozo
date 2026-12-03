/**
 * Sistema de diseño — punto de entrada. Importar desde acá: `import { Button, Slider, curveStyle } from '../ui'`.
 * Guía de uso: src/ui/README.md. Decisiones: docs/decisiones/0004-sistema-de-diseno.md.
 */
export { BASE_TOKENS, THEMES, UI_SCALES, canvasFont, cssVarName, installTokens, scalePx, scaledTokens, tokensToCss, uiScaleFactor, type ThemeTokens, type ThemeColors, type SceneColors, type UiScaleDef, type ViewerColors } from './tokens';
export { DEFAULT_UI_SCALE, getUiScale, getUiScaleFactor, initUiScale, resolveUiScale, scaledCss, setUiScale, subscribeUiScale, uiPx, useUiScale, useUiScaleFactor, type UiScale } from './uiScale';
export {
  getResolvedTheme,
  getThemePreference,
  getThemeTokens,
  initTheme,
  prefersReducedMotion,
  setThemePreference,
  subscribeTheme,
  useResolvedTheme,
  useThemePreference,
  useThemeTokens,
  type ThemeName,
  type ThemePreference,
} from './theme';
export { CURVE_PALETTE, CURVE_SWATCHES, FILL_PALETTE, SEQUENTIAL_PALETTE, ZONE_PALETTE, curveStyle, rampColor, dashPattern, fillColor, zoneColor, categoricalColor, type CurveStyle, type FillId, type LineStyle } from './curves';
export { contrastRatio, ensureContrast, mix, withAlpha } from './color';
export { decimalsForStep, formatNumber, formatParamValue, parseDecimal } from './format';
export { copyText } from './clipboard';
export { positionToValue, stepValue, valueToPosition } from './scale';

export { Icon, ICON_NAMES, type IconName } from './components/Icon';
export { BrandMark, BrandName, BrandWordmark, PRODUCT_NAME, type BrandMarkProps } from './components/Brand';
export { brandMarkSvg } from './brandSvg';
export { Button, IconButton, type ButtonProps, type ButtonVariant } from './components/Button';
export { Checkbox, SegmentedControl, Switch, TabPanel, Tabs, type SegmentOption, type TabItem } from './components/Choice';
export { Field, NumberField, Select, Slider, SliderField, TextArea, TextField, type SelectOption, type TextAreaProps } from './components/Fields';
export { Badge, Callout, Chip, EmptyState, StatusDot, type Tone } from './components/Feedback';
export { Dialog } from './components/Dialog';
export { ContextMenu, Menu, type ContextMenuProps, type MenuEntry } from './components/Menu';
export { Popover } from './components/Popover';
export { ColorPicker } from './components/ColorPicker';
export { Toaster, dismissAllToasts, dismissToast, toast } from './components/Toast';
export { Tooltip } from './components/Tooltip';
export { Panel, ResizeHandle, Section } from './components/Layout';
export { DataTable, type Column } from './components/DataTable';
export { Spinner } from './components/Spinner';
export { Stepper, type StepperItem, type StepperStatus } from './components/Stepper';
export { WizardSteps, type WizardStep } from './components/WizardSteps';
export { FileDrop } from './components/FileDrop';
export { ThemeToggle } from './components/ThemeToggle';
export { UiScaleToggle } from './components/UiScaleToggle';
export { useFlash } from './components/useFlash';
export { CurveLegend, CurveSwatch } from './components/CurveLegend';
export { CommandLayer, IS_MAC_PLATFORM, useCommandSource } from './components/CommandPalette';
export {
  closeCommandPalette,
  commandForKey,
  commandScore,
  fold,
  formatShortcut,
  highlightRanges,
  isTypingTarget,
  listCommands,
  openCommandPalette,
  openShortcutSheet,
  registerCommandSource,
  searchCommands,
  shortcutMatches,
  sourceOf,
  type Command,
  type CommandSource,
  type Shortcut,
} from './commands';
