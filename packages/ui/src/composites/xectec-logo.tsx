export function XecTecLogo({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="6" fill="#0F6CBD" />
      <rect x="7" y="7" width="8" height="8" rx="1.5" fill="#FFFFFF" />
      <rect x="17" y="7" width="8" height="8" rx="1.5" fill="#93C5FD" />
      <rect x="7" y="17" width="8" height="8" rx="1.5" fill="#93C5FD" />
      <rect x="17" y="17" width="8" height="8" rx="1.5" fill="#FFFFFF" />
    </svg>
  );
}
