const { createCopies } = require('./worker-database');

module.exports = ({ maxWorkers }) => createCopies(maxWorkers);
