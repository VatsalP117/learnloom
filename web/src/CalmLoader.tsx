type CalmLoaderProps = {
  label?: string;
  detail?: string;
  variant?: "screen" | "inline";
};

export default function CalmLoader({
  label = "Opening Learnloom…",
  detail = "",
  variant = "screen",
}: CalmLoaderProps) {
  const Element = variant === "screen" ? "main" : "div";

  return (
    <Element
      className={`calm-loader calm-loader-${variant}`}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <div className="calm-loader-content">
        <span className="calm-loader-shuttle" aria-hidden="true" />
        <strong>{label}</strong>
        {detail ? <span className="calm-loader-detail">{detail}</span> : null}
      </div>
    </Element>
  );
}
