/** A server name with the color of each letter (`nameColors` of the directory: "ff0000,,00ff00", one entry per character). */
export function ServerName({ name, colors }: { name: string; colors?: string | null }) {
  if (!colors) return <>{name}</>;
  const parts = colors.toLowerCase().split(",");
  return (
    <>
      {Array.from(name).map((ch, i) => (/^[0-9a-f]{6}$/.test(parts[i] ?? "") ? <span key={i} style={{ color: `#${parts[i]}` }}>{ch}</span> : <span key={i}>{ch}</span>))}
    </>
  );
}
