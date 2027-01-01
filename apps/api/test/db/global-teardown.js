const { dropCopies } = require('./worker-database');

module.exports = ({ maxWorkers }) => dropCopies(maxWorkers);
