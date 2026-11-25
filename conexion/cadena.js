require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env') });
const Connection = require('tedious').Connection;
const Request = require('tedious').Request;
const TYPES = require('tedious').TYPES;

////las credenciales se leen del archivo .env (ver .env.example)
const faltantes = ['DB_SERVER', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'].filter((k) => !process.env[k]);
if (faltantes.length) {
    throw new Error(`Faltan variables en .env: ${faltantes.join(', ')} (ver .env.example)`);
}

const config = {
    server: process.env.DB_SERVER,
    authentication: {
        type: 'default',
        options: {
            userName: process.env.DB_USER,
            password: process.env.DB_PASSWORD
        }
    },
    options: {
        encrypt: false,
        database: process.env.DB_NAME,
        rowCollectionOnRequestCompletion: true,
        trustServerCertificate: true
    }
}

module.exports = {config, Connection, Request, TYPES}
