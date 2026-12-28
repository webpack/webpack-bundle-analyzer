import PropTypes from "prop-types";
import PureComponent from "../lib/PureComponent.jsx";

import * as styles from "./BuildProblems.css";

const ProblemsType = PropTypes.arrayOf(
  PropTypes.shape({
    message: PropTypes.string.isRequired,
    source: PropTypes.string,
  }),
);

export default class BuildProblems extends PureComponent {
  static propTypes = {
    errors: ProblemsType.isRequired,
    warnings: ProblemsType.isRequired,
  };

  render({ errors, warnings }) {
    return (
      <div>
        {this.renderProblems("Errors", errors, styles.errors)}
        {this.renderProblems("Warnings", warnings, styles.warnings)}
      </div>
    );
  }

  renderProblems(label, problems, className) {
    if (problems.length === 0) return null;

    return (
      <details className={className}>
        <summary className={styles.summary}>
          {label} ({problems.length})
        </summary>
        <ul className={styles.list}>
          {problems.map(({ message, source }, index) => (
            <li key={index} className={styles.item}>
              {source && <div className={styles.source}>{source}</div>}
              <div className={styles.message}>{message}</div>
            </li>
          ))}
        </ul>
      </details>
    );
  }
}
