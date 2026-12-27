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
