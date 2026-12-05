import styles from './floating-page.module.css';

export default function BlueBackdrop({ variant }: { variant?: 'demo' } = {}) {
  return (
    <div className={variant === 'demo' ? `${styles.backdrop} ${styles.demoBackdrop}` : styles.backdrop} aria-hidden="true">
      <span /><span /><span /><span /><span />
      {variant === 'demo' && <><span /><span /><span /><span /><span /><span /></>}
    </div>
  );
}
