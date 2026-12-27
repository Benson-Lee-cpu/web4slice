import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

const base = (props: IconProps): SVGProps<SVGSVGElement> => ({
  width: 16,
  height: 16,
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  ...props,
});

export const UploadIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 10.5V2.75" />
    <path d="M4.75 6L8 2.75L11.25 6" />
    <path d="M2.5 11.25V12.5C2.5 13.05 2.95 13.5 3.5 13.5H12.5C13.05 13.5 13.5 13.05 13.5 12.5V11.25" />
  </svg>
);

export const DownloadIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 2.5V10.25" />
    <path d="M4.75 7.25L8 10.5L11.25 7.25" />
    <path d="M2.5 11.25V12.5C2.5 13.05 2.95 13.5 3.5 13.5H12.5C13.05 13.5 13.5 13.05 13.5 12.5V11.25" />
  </svg>
);

export const CubeIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 1.75L13.5 4.9V11.1L8 14.25L2.5 11.1V4.9L8 1.75Z" />
    <path d="M2.5 4.9L8 8.05L13.5 4.9" />
    <path d="M8 8.05V14.25" />
  </svg>
);

export const LayersIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 2.25L13.75 5.25L8 8.25L2.25 5.25L8 2.25Z" />
    <path d="M2.25 8.25L8 11.25L13.75 8.25" />
    <path d="M2.25 11L8 14L13.75 11" />
  </svg>
);

export const SlidersIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.5 4.25H6.5M9.5 4.25H13.5" />
    <circle cx="8" cy="4.25" r="1.5" />
    <path d="M2.5 8H4.5M7.5 8H13.5" />
    <circle cx="6" cy="8" r="1.5" />
    <path d="M2.5 11.75H9.5M12.5 11.75H13.5" />
    <circle cx="11" cy="11.75" r="1.5" />
  </svg>
);

export const SmoothWaveIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5.5 2.25C5.5 5 10.5 5.5 10.5 8C10.5 10.5 5.5 11 5.5 13.75" />
    <path d="M10.5 2.25C10.5 5 5.5 5.5 5.5 8C5.5 10.5 10.5 11 10.5 13.75" opacity="0.45" />
  </svg>
);

export const SolidSliceIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="2.5" y="2.25" width="11" height="3" rx="0.75" />
    <rect x="3.5" y="6.5" width="10" height="3" rx="0.75" />
    <rect x="2.5" y="10.75" width="10" height="3" rx="0.75" />
  </svg>
);

export const ContourStepIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <ellipse cx="8" cy="4" rx="4.5" ry="1.75" />
    <path d="M3.5 8C3.5 8.95 5.5 9.75 8 9.75C10.5 9.75 12.5 8.95 12.5 8" />
    <path d="M3.5 12C3.5 12.95 5.5 13.75 8 13.75C10.5 13.75 12.5 12.95 12.5 12" />
  </svg>
);

export const SpiralIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 8C8 7.1 8.8 6.5 9.6 6.7C10.8 7 11.2 8.4 10.7 9.6C10 11.3 7.8 11.9 6.2 11.1C4 10 3.4 7.1 4.6 4.9C6 2.4 9.3 1.7 11.8 3.2" />
  </svg>
);

export const MoveAxesIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 2.25V13.75M2.25 8H13.75" />
    <path d="M6.25 4L8 2.25L9.75 4M6.25 12L8 13.75L9.75 12M4 6.25L2.25 8L4 9.75M12 6.25L13.75 8L12 9.75" />
  </svg>
);

export const RangeBracketIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3 4.5H13M3 11.5H13" />
    <path d="M8 4.5V11.5" />
    <path d="M6.25 6.25L8 4.5L9.75 6.25M6.25 9.75L8 11.5L9.75 9.75" />
  </svg>
);

export const FileMeshIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 2.25H9.5L12.5 5.25V13.25C12.5 13.5 12.25 13.75 12 13.75H4C3.75 13.75 3.5 13.5 3.5 13.25V2.75C3.5 2.5 3.75 2.25 4 2.25Z" />
    <path d="M9.5 2.25V5.25H12.5" />
    <path d="M8 7.25L10.25 8.6V11.15L8 12.5L5.75 11.15V8.6L8 7.25Z" />
  </svg>
);

export const TargetIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="8" cy="8" r="5.25" />
    <circle cx="8" cy="8" r="1.75" />
    <path d="M8 1.5V3.25M8 12.75V14.5M1.5 8H3.25M12.75 8H14.5" />
  </svg>
);

export const PlusIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 3.25V12.75M3.25 8H12.75" />
  </svg>
);

export const TrashIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3 4.5H13" />
    <path d="M6 4.5V3C6 2.6 6.3 2.25 6.75 2.25H9.25C9.7 2.25 10 2.6 10 3V4.5" />
    <path d="M4.25 4.5L4.85 12.75C4.9 13.2 5.25 13.5 5.7 13.5H10.3C10.75 13.5 11.1 13.2 11.15 12.75L11.75 4.5" />
  </svg>
);

export const RotateLeftIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4.25 4.75H2V2.5" />
    <path d="M2.4 4.75A5.75 5.75 0 1 1 3.2 11.2" />
  </svg>
);

export const RotateRightIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M11.75 4.75H14V2.5" />
    <path d="M13.6 4.75A5.75 5.75 0 1 0 12.8 11.2" />
  </svg>
);

export const ResetViewIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.5 5.5V3.5C2.5 2.95 2.95 2.5 3.5 2.5H5.5" />
    <path d="M10.5 2.5H12.5C13.05 2.5 13.5 2.95 13.5 3.5V5.5" />
    <path d="M13.5 10.5V12.5C13.5 13.05 13.05 13.5 12.5 13.5H10.5" />
    <path d="M5.5 13.5H3.5C2.95 13.5 2.5 13.05 2.5 12.5V10.5" />
    <circle cx="8" cy="8" r="1.5" />
  </svg>
);

export const WireframeIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 2L13.5 5.2V10.8L8 14L2.5 10.8V5.2L8 2Z" />
    <path d="M2.5 5.2L13.5 10.8M13.5 5.2L2.5 10.8M8 2V14" />
  </svg>
);

export const PaletteIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="8" cy="8" r="5.75" />
    <circle cx="5.75" cy="6.75" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="8.25" cy="5.25" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="10.5" cy="7" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="9.75" cy="10.25" r="1.25" />
  </svg>
);

export const HelpIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="8" cy="8" r="5.75" />
    <path d="M6.35 6.35A1.75 1.75 0 0 1 9.75 6.9C9.75 8 8 8.3 8 9.25" />
    <circle cx="8" cy="11.25" r="0.65" fill="currentColor" stroke="none" />
  </svg>
);

export const CloseIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 4L12 12M12 4L4 12" />
  </svg>
);

export const RefreshIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12.75 4.25V7H10" />
    <path d="M12.6 7A4.75 4.75 0 1 0 12.1 10.4" />
  </svg>
);

export const AlertIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 2.4L13.85 12.75H2.15L8 2.4Z" />
    <path d="M8 6.25V9.25" />
    <circle cx="8" cy="11.1" r="0.6" fill="currentColor" stroke="none" />
  </svg>
);

export const CheckIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3.25 8.5L6.5 11.75L12.75 4.5" />
  </svg>
);

export const ScaleIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M9.5 2.5H13.5V6.5" />
    <path d="M13.5 2.5L9 7" />
    <path d="M6.5 13.5H2.5V9.5" />
    <path d="M2.5 13.5L7 9" />
  </svg>
);

export const ArrowLeftIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M10 3.75L5.75 8L10 12.25" />
  </svg>
);

export const ArrowRightIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6 3.75L10.25 8L6 12.25" />
  </svg>
);

export const PanelCollapseIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="2.25" y="2.75" width="11.5" height="10.5" rx="1.5" />
    <path d="M6.25 2.75V13.25" />
  </svg>
);

export const UndoIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4.25 5.5H2V3.25" />
    <path d="M2.5 5.5A5.5 5.5 0 1 1 3.75 11.75" />
  </svg>
);

export const RedoIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M11.75 5.5H14V3.25" />
    <path d="M13.5 5.5A5.5 5.5 0 1 0 12.25 11.75" />
  </svg>
);

export const EyeIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M1.75 8C3 5.25 5.25 3.75 8 3.75C10.75 3.75 13 5.25 14.25 8C13 10.75 10.75 12.25 8 12.25C5.25 12.25 3 10.75 1.75 8Z" />
    <circle cx="8" cy="8" r="1.75" />
  </svg>
);

export const EyeOffIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.25 2.25L13.75 13.75" />
    <path d="M6.5 4C7 3.85 7.5 3.75 8 3.75C10.75 3.75 13 5.25 14.25 8C13.75 9.1 13 10 12.1 10.7" />
    <path d="M9.6 11.95C9.1 12.15 8.55 12.25 8 12.25C5.25 12.25 3 10.75 1.75 8C2.35 6.65 3.25 5.6 4.35 4.85" />
  </svg>
);

export const LockIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3.5" y="7.25" width="9" height="6.25" rx="1.5" />
    <path d="M5.5 7.25V5.25C5.5 3.85 6.6 2.75 8 2.75C9.4 2.75 10.5 3.85 10.5 5.25V7.25" />
  </svg>
);

export const MeshReduceIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 2.25L13.5 5.4V10.6L8 13.75L2.5 10.6V5.4L8 2.25Z" />
    <path d="M2.5 5.4L13.5 10.6" opacity="0.55" />
    <path d="M8 2.25V13.75" opacity="0.55" />
  </svg>
);

/** Bespoke geometric orthographic silhouette icons for built-in demo models (28x28) */
export const CylHemiSilhouette = (p: IconProps) => (
  <svg width={28} height={28} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <path d="M9.5 24V10.5C9.5 7.46 11.51 5 14 5C16.49 5 18.5 7.46 18.5 10.5V24H9.5Z" fill="currentColor" fillOpacity="0.12" />
    <path d="M9.5 13.5H18.5M9.5 18.5H18.5" opacity="0.45" />
  </svg>
);

export const BoxSilhouette = (p: IconProps) => (
  <svg width={28} height={28} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <path d="M7.5 6H20.5V24H7.5V6Z" fill="currentColor" fillOpacity="0.12" />
    <path d="M7.5 12H20.5M7.5 18H20.5" opacity="0.45" />
  </svg>
);

export const FrustumSilhouette = (p: IconProps) => (
  <svg width={28} height={28} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <path d="M9.5 7.5H18.5L22 23.5H6L9.5 7.5Z" fill="currentColor" fillOpacity="0.12" />
    <path d="M8.3 13H19.7M7.1 18.5H20.9" opacity="0.45" />
  </svg>
);
