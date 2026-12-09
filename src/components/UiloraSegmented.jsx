import { useId } from 'react';
import { motion, useReducedMotion } from 'motion/react';

// Adapted from Uilora's Classic Selectors animated pill pattern.
export default function UiloraSegmented({ options, value, onChange, ariaLabel, className = '' }) {
    const id = useId();
    const reduceMotion = useReducedMotion();

    return <div className={`uilora-segmented ${className}`.trim()} role="group" aria-label={ariaLabel}>
        {options.map((option) => {
            const selected = option.value === value;
            return <button
                key={option.value}
                className="uilora-segmented__item"
                type="button"
                aria-pressed={selected}
                onClick={() => onChange(option.value)}
            >
                {selected && <motion.span
                    className="uilora-segmented__indicator"
                    layoutId={`uilora-segment-${id}`}
                    transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 430, damping: 34 }}
                    aria-hidden="true"
                />}
                {option.leading && <span className="uilora-segmented__leading" aria-hidden="true">{option.leading}</span>}
                <span className="uilora-segmented__label">{option.label}</span>
                {option.count != null && <small className="uilora-segmented__badge">{option.count}</small>}
            </button>;
        })}
    </div>;
}
