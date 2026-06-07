require('dotenv').config();

const config = require('./config.json');
const FocalApp = require('./core/FocalApp');

const app = new FocalApp(config);
app.start();