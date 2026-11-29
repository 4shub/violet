import { connectionTypes, type ConnectionType } from '../../shared/chat';

export function ConnectionTypePicker({
  labelId,
  value,
  disabled,
  onChange,
}: {
  labelId: string;
  value: ConnectionType;
  disabled?: boolean;
  onChange: (value: ConnectionType) => void;
}) {
  return (
    <div className="connection-types" role="radiogroup" aria-labelledby={labelId}>
      {connectionTypes.map((type) => (
        <label key={type}>
          <input
            type="radio"
            name={labelId}
            checked={value === type}
            disabled={disabled}
            onChange={() => onChange(type)}
          />
          <span>{type}</span>
        </label>
      ))}
    </div>
  );
}
