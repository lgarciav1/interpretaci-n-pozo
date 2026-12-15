/**
 * Imágenes del deck de defensa. Las diapositivas las nombran como `/_blob/<id>` (el id del editor donde se armó el
 * deck); acá cada id apunta a la captura que ya vive en `docs/`, sin duplicarla. En el build, vite-plugin-singlefile
 * incrusta cada import como data: URL, así que la presentación funciona sin conexión.
 */
import cabina from '../../../docs/capturas/revision-ui-instrumento/cabina-despues.webp';
import analizar from '../../../docs/capturas/revision-ui-instrumento/analizar-despues.webp';
import inicio from '../../../docs/capturas/ini_crop.webp';
import mdt from '../../../docs/manual/img/23-mdt.webp';
import corona from '../../../docs/manual/img/24-corona.webp';
import tendencias from '../../../docs/manual/img/27-tendencias.webp';
import histograma from '../../../docs/manual/img/hist-zoom.webp';
import conclusiones from '../../../docs/manual/img/wit-conclusiones.webp';
import origen from '../../../docs/capturas/origen/origen-claro.png';
import calibracion from '../../../docs/capturas/replica-tp/calibracion-B.png';

export const DECK_IMAGES: Readonly<Record<string, string>> = {
  '48a4ea18ce813630b498b004a8804321': cabina,
  '1a7242d9d1f41135487b8c2ae53c4f74': analizar,
  '48cea17263d0341b325cecd29a04c6c3': inicio,
  afc125467226387153eb33ba28547fbd: mdt,
  '193b28510962911d8f62aac45f287237': corona,
  '3a41871fd9e598908b07334a5a533408': tendencias,
  '8262cd06b8433455594678b6663d31c5': histograma,
  '6a045b16a96e157d494e997a9815b98c': conclusiones,
  dff699d0d3de70c978476d69070def7e: origen,
  '9059bd5679f9189afff2ae4695248851': calibracion,
};
