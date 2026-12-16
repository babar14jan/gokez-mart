interface StartDeliveringFromLabelProps {
  label: string;
}

/**
 * Renders "Start delivering from <label>", with the am/pm token in the
 * label lowercased, so the line reads e.g. "Start delivering from 8:00 am today".
 */
export default function StartDeliveringFromLabel({ label }: StartDeliveringFromLabelProps) {
  const match = label.match(/^(.+?)\s+(AM|PM)(?:\s+(.*))?$/i);
  if (!match) {
    return <>{`Start delivering from ${label}`}</>;
  }
  return (
    <>
      Start delivering from <span>{match[1]}</span>{' '}
      <span>{match[2].toLowerCase()}</span>
      {match[3] ? <> {match[3]}</> : null}
    </>
  );
}
