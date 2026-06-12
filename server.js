const express = require('express');
const http = require('http');
const { Server } = require("socket.io");
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const SECRET_KEY = 'clave_secreta_para_jwt_cambiar_en_produccion';
const { enviarCorreo } = require('./emailService');
const { redactarCorreoSolicitud, redactarCorreoRespuesta } = require('./aiService');

// ─── Asegurar que existan las carpetas de archivos ───────────────────────────
const fotoPerfilTDir = path.join(__dirname, 'private', 'fotoPerfilT');
const fotoPerfilADir = path.join(__dirname, 'private', 'fotoPerfilA');
const cvDir = path.join(__dirname, 'private', 'cv');
const chatUploadsDir = path.join(__dirname, 'private', 'chatUploads');
if (!fs.existsSync(fotoPerfilTDir)) fs.mkdirSync(fotoPerfilTDir, { recursive: true });
if (!fs.existsSync(fotoPerfilADir)) fs.mkdirSync(fotoPerfilADir, { recursive: true });
if (!fs.existsSync(cvDir)) fs.mkdirSync(cvDir, { recursive: true });
if (!fs.existsSync(chatUploadsDir)) fs.mkdirSync(chatUploadsDir, { recursive: true });

// ─── Configuración de Multer para Chat ───────────────────────────────────────
const storageChat = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, chatUploadsDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, 'chat-' + uniqueSuffix + path.extname(file.originalname));
    }
});
const uploadChat = multer({
    storage: storageChat,
    limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB límite solicitado por el usuario
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase().replace(/^\./, '');
        const blacklist = ['exe', 'msi', 'bat', 'cmd', 'sh', 'bash', 'bin', 'jar', 'com', 'vbs', 'scr', 'pif', 'hta', 'cpl', 'msc', 'reg', 'ps1', 'psm1', 'psd1', 'lnk', 'wsf', 'inf', 'run', 'pkg', 'app', 'vbe', 'jse'];
        if (blacklist.includes(ext)) {
            return cb(new Error('Archivos ejecutables no están permitidos por razones de seguridad.'));
        }
        cb(null, true);
    }
});

// ─── Configuración de Multer para tutor maestro ──────────────────────────────
const storageTutorMaestro = multer.diskStorage({
    destination: (req, file, cb) => {
        if (file.fieldname === 'foto') cb(null, fotoPerfilTDir);
        else if (file.fieldname === 'cv') cb(null, cvDir);
        else cb(new Error('Campo de archivo no reconocido'), null);
    },
    filename: (req, file, cb) => {
        const nocontrol = req.body.nocontrol || 'sin_control';
        const ext = path.extname(file.originalname);
        if (file.fieldname === 'foto') cb(null, `pf${nocontrol}${ext}`);
        else if (file.fieldname === 'cv') cb(null, `cv${nocontrol}.pdf`);
        else cb(new Error('Campo de archivo no reconocido'), null);
    }
});
const uploadTutorMaestro = multer({
    storage: storageTutorMaestro,
    limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
    fileFilter: (req, file, cb) => {
        if (file.fieldname === 'foto' && !file.mimetype.startsWith('image/')) {
            return cb(new Error('La foto debe ser una imagen válida'));
        }
        if (file.fieldname === 'cv' && file.mimetype !== 'application/pdf') {
            return cb(new Error('El CV debe ser un archivo PDF'));
        }
        cb(null, true);
    }
});

const storageTutorAlumno = multer.diskStorage({
    destination: (req, file, cb) => {
        if (file.fieldname === 'foto') cb(null, fotoPerfilTDir);
        else if (file.fieldname === 'cv') cb(null, cvDir);
        else cb(new Error('Campo de archivo no reconocido'), null);
    },
    filename: (req, file, cb) => {
        const nocontrol = req.body.nocontrol || 'sin_control';
        const ext = path.extname(file.originalname);
        if (file.fieldname === 'foto') cb(null, `pf${nocontrol}${ext}`);
        else if (file.fieldname === 'cv') cb(null, `cv${nocontrol}.pdf`);
        else cb(new Error('Campo de archivo no reconocido'), null);
    }
});
const uploadTutorAlumno = multer({
    storage: storageTutorAlumno,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (file.fieldname === 'foto' && !file.mimetype.startsWith('image/')) return cb(new Error('La foto debe ser una imagen válida'));
        if (file.fieldname === 'cv' && file.mimetype !== 'application/pdf') return cb(new Error('El CV debe ser un archivo PDF'));
        cb(null, true);
    }
});

const storageAsesorado = multer.diskStorage({
    destination: (req, file, cb) => {
        if (file.fieldname === 'foto') cb(null, fotoPerfilADir);
        else cb(new Error('Campo de archivo no reconocido'), null);
    },
    filename: (req, file, cb) => {
        const nocontrol = req.body.nocontrol || 'sin_control';
        const ext = path.extname(file.originalname);
        if (file.fieldname === 'foto') cb(null, `pf${nocontrol}${ext}`);
        else cb(new Error('Campo de archivo no reconocido'), null);
    }
});
const uploadAsesorado = multer({
    storage: storageAsesorado,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (file.fieldname === 'foto' && !file.mimetype.startsWith('image/')) return cb(new Error('La foto debe ser una imagen válida'));
        cb(null, true);
    }
});

const knex = require('knex')({
    client: 'sqlite3',
    connection: {
        filename: path.join(__dirname, 'dev.sqlite3')
    },
    useNullAsDefault: true
});

async function setupDatabase() {
    console.log("🔍 Verificando estado de la base de datos...");

    // Ejecutar Estructura (V1__init.sql)
    const sqlPath = path.join(__dirname, 'migrations', 'V1__init.sql');
    if (fs.existsSync(sqlPath)) {
        const sqlContent = fs.readFileSync(sqlPath, 'utf8');
        const queries = sqlContent.split(';').filter(q => q.trim() !== '');
        for (let q of queries) {
            try { await knex.raw(q); } catch (err) {
                if (!err.message.includes('already exists')) console.error("❌ Error Estructura:", err.message);
            }
        }
        console.log("✅ Tablas verificadas/creadas.");
    }

    // ── Migración incremental: agregar columnas nuevas si no existen ──────────
    // SQLite no modifica tablas existentes con CREATE TABLE IF NOT EXISTS,
    // por eso debemos hacer ALTER TABLE manualmente al arrancar.
    try {
        await knex.raw(`ALTER TABLE Maestro ADD COLUMN ultimoGrado_estudios TEXT`);
        console.log("✅ Columna ultimoGrado_estudios agregada a Maestro.");
    } catch (err) {
        if (!err.message.includes('duplicate column name')) {
            console.error("❌ Error migrando columna:", err.message);
        }
        // Si ya existe, ignorar el error silenciosamente
    }

    try {
        await knex.raw(`ALTER TABLE Tutorias ADD COLUMN temas TEXT`);
        console.log("✅ Columna temas agregada a Tutorias.");
    } catch (err) {
        if (!err.message.includes('duplicate column name') && !err.message.includes('already exists')) {
            console.error("❌ Error migrando columna temas:", err.message);
        }
    }

    try {
        await knex.raw(`
            CREATE TABLE IF NOT EXISTS ChatMessages (
                idMessage INTEGER PRIMARY KEY AUTOINCREMENT,
                idAsesoria INTEGER NOT NULL,
                senderId INTEGER NOT NULL,
                senderRole TEXT NOT NULL,
                messageType TEXT NOT NULL,
                content TEXT NOT NULL,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (idAsesoria) REFERENCES asesoria(idAsesoria)
            )
        `);
        console.log("✅ Tabla ChatMessages verificada/creada.");
    } catch (err) {
        console.error("❌ Error creando tabla ChatMessages:", err.message);
    }

    try {
        await knex.raw(`ALTER TABLE ChatMessages ADD COLUMN isRead INTEGER DEFAULT 0`);
        console.log("✅ Columna isRead agregada a ChatMessages.");
    } catch (err) {
        if (!err.message.includes('duplicate column name') && !err.message.includes('already exists')) {
            console.error("❌ Error migrando columna isRead:", err.message);
        }
    }

    try {
        await knex.raw(`
            CREATE TABLE IF NOT EXISTS CalificacionesTutor (
                idCalificacion INTEGER PRIMARY KEY AUTOINCREMENT,
                idAsesoria INTEGER NOT NULL UNIQUE,
                idtutor INTEGER NOT NULL,
                idasesorados INTEGER NOT NULL,
                calificacion INTEGER NOT NULL CHECK(calificacion >= 1 AND calificacion <= 5),
                fecha DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(idAsesoria) REFERENCES asesoria(idAsesoria),
                FOREIGN KEY(idtutor) REFERENCES Tutores(idTutores),
                FOREIGN KEY(idasesorados) REFERENCES Asesorados(idasesorados)
            )
        `);
        console.log("✅ Tabla CalificacionesTutor verificada/creada.");
    } catch (err) {
        console.error("❌ Error creando tabla CalificacionesTutor:", err.message);
    }

    // Insertar Semilla si la tabla alumnos está vacía (V2__seed.sql)
    try {
        const [{ total }] = await knex('alumnos').count('* as total');
        if (total === 0) {
            const seedPath = path.join(__dirname, 'migrations', 'V2__seed.sql');
            if (fs.existsSync(seedPath)) {
                const seedContent = fs.readFileSync(seedPath, 'utf8');
                const seedQueries = seedContent.split(';').filter(q => q.trim() !== '');
                for (let q of seedQueries) { await knex.raw(q); }
                console.log("✅ Datos semilla cargados.");
            }
        }
    } catch (err) { console.error("❌ Error Semilla:", err.message); }

}

setupDatabase();



const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: "*", methods: ["GET", "POST"] }
});
const PORT = process.env.PORT || 3000;

// Configuración de Socket.io
io.use((socket, next) => {
    // Extraer token de las cookies
    let token;
    if (socket.handshake.headers.cookie) {
        const cookies = socket.handshake.headers.cookie.split(';');
        for (let c of cookies) {
            const [key, value] = c.trim().split('=');
            if (key === 'token') token = value;
        }
    }
    if (!token) return next(new Error('Authentication error'));
    
    try {
        const decoded = jwt.verify(token, SECRET_KEY);
        socket.user = decoded;
        next();
    } catch (err) {
        next(new Error('Authentication error'));
    }
});

io.on('connection', (socket) => {
    console.log(`Usuario conectado al socket: ${socket.user.id}`);

    // Unirse a la sala de una asesoría específica
    socket.on('join room', (idAsesoria) => {
        socket.join(`asesoria_${idAsesoria}`);
        console.log(`Usuario ${socket.user.id} se unió a la sala asesoria_${idAsesoria}`);
    });

    // Recibir un mensaje del cliente y guardarlo/emitirlo
    socket.on('chat message', async (msgData) => {
        const { idAsesoria, messageType, content } = msgData;
        try {
            // Determinar rol
            const role = socket.user.role;
            const insertId = await knex('ChatMessages').insert({
                idAsesoria,
                senderId: socket.user.id,
                senderRole: role,
                messageType,
                content
            });
            const [newMsg] = await knex('ChatMessages').where({ idMessage: insertId[0] });
            
            // Emitir a todos en la sala (incluyendo el emisor)
            io.to(`asesoria_${idAsesoria}`).emit('chat message', newMsg);
        } catch (err) {
            console.error('Error guardando mensaje:', err);
        }
    });

    socket.on('disconnect', () => {
        console.log(`Usuario desconectado: ${socket.user.id}`);
    });
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// ─── Middleware de Autenticación JWT ─────────────────────────────────────────
const authMiddleware = (req, res, next) => {
    // Excluir de autenticación los endpoints de login y registro
    if (
        req.path.startsWith('/api/login') ||
        req.path.startsWith('/api/register') ||
        req.path.startsWith('/api/alumnos') ||
        req.path.startsWith('/api/maestro') ||
        req.path.startsWith('/api/planes-estudio') ||
        req.path.startsWith('/api/tutorias')
    ) {
        return next();
    }

    const token = req.cookies.token;
    if (!token) {
        // Si no hay token, redirigir a login
        return res.redirect('/login.html');
    }

    try {
        const decoded = jwt.verify(token, SECRET_KEY);
        req.user = decoded; // Guardamos los datos del usuario en la petición
        next();
    } catch (err) {
        // Token inválido o expirado
        res.clearCookie('token');
        return res.redirect('/login.html');
    }
};

app.use(express.static(path.join(__dirname, 'public')));

// El middleware protegerá todas las rutas estáticas debajo (es decir, la carpeta private) y otras APIs si las hay.
app.use(authMiddleware);

app.use(express.static(path.join(__dirname, 'private')));

app.post('/api/login', async (req, res) => {
    try {
        const { nocontrol, password, role } = req.body;

        if (!nocontrol || !password || !role) {
            return res.status(400).json({ success: false, message: 'Faltan credenciales o el rol' });
        }

        const claveProcesada = String(password).substring(0, 8);

        let user = await knex('Alumnos')
            .where({ nocontrol: nocontrol, clave: claveProcesada })
            .first();

        let isMaestro = false;

        if (!user) {
            // Intentar buscar en Maestros
            user = await knex('Maestro')
                .where({ nocontrol: nocontrol, clave: claveProcesada })
                .first();
            if (user) isMaestro = true;
        }

        if (user) {
            if (role === 'asesorado') {
                if (isMaestro) {
                    return res.status(403).json({ success: false, message: 'Los maestros no pueden iniciar sesión como asesorados.' });
                }
                const asesorado = await knex('Asesorados')
                    .where({ idalumnos: user.idalumnos })
                    .first();
                if (!asesorado) {
                    return res.status(403).json({ success: false, message: 'El usuario no está registrado como asesorado. Por favor regístrate primero.' });
                }
            } else if (role === 'tutor') {
                let tutor;
                if (isMaestro) {
                    tutor = await knex('Tutores').where({ idmaestro: user.idmaestro }).first();
                } else {
                    tutor = await knex('Tutores').where({ idalumnos: user.idalumnos }).first();
                }

                if (!tutor) {
                    return res.status(403).json({ success: false, message: 'El usuario no está registrado como tutor. Por favor regístrate primero.' });
                }
            }

            const userId = isMaestro ? user.idmaestro : user.idalumnos;

            const token = jwt.sign(
                { id: userId, nocontrol: user.nocontrol, role: role, isMaestro: isMaestro },
                SECRET_KEY,
                { expiresIn: '2h' }
            );

            res.cookie('token', token, { httpOnly: true, secure: false });

            res.json({
                success: true,
                message: 'Login exitoso',
                data: {
                    id: userId,
                    nombre: user.nombre,
                    nocontrol: user.nocontrol,
                    role: role,
                    isMaestro: isMaestro
                }
            });
        } else {
            res.status(401).json({ success: false, message: 'Número de control o contraseña incorrectos' });
        }
    } catch (error) {
        console.error("Error en login:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

app.get('/api/logout', (req, res) => {
    res.clearCookie('token');
    res.redirect('/login.html');
});

app.post('/api/register/asesorado', uploadAsesorado.single('foto'), async (req, res) => {
    try {
        const { nocontrol, clave, telefono, materia_interes } = req.body;

        if (!nocontrol || !clave) {
            return res.status(400).json({ success: false, message: 'Faltan datos obligatorios (nocontrol o clave)' });
        }

        const alumno = await knex('Alumnos').where({ nocontrol: nocontrol }).first();

        if (!alumno) {
            return res.status(404).json({ success: false, message: 'El número de control no existe en nuestros registros' });
        }

        if (String(alumno.clave) !== String(clave)) {
            return res.status(401).json({ success: false, message: 'Clave incorrecta' });
        }

        // Actualizar teléfono si fue proporcionado
        if (telefono) {
            await knex('Alumnos').where({ idalumnos: alumno.idalumnos }).update({ telefono });
        }

        const urlFoto = req.file ? `fotoPerfilA/${req.file.filename}` : null;

        let materiasStr = '';
        try {
            const arr = JSON.parse(materia_interes);
            materiasStr = Array.isArray(arr) ? arr.join(',') : materia_interes;
        } catch {
            materiasStr = materia_interes || '';
        }

        // Verificar si ya está como asesorado
        const asesorado = await knex('Asesorados').where({ idalumnos: alumno.idalumnos }).first();
        if (!asesorado) {
            await knex('Asesorados').insert({
                idalumnos: alumno.idalumnos,
                materias: materiasStr,
                url_foto_perfil: urlFoto,
                telefono: telefono || null
            });
        } else {
            // Si ya existe, lo actualizamos
            const updateData = { status: 0 };
            if (materiasStr) updateData.materias = materiasStr;
            if (urlFoto) updateData.url_foto_perfil = urlFoto;
            if (telefono) updateData.telefono = telefono;

            await knex('Asesorados').where({ idalumnos: alumno.idalumnos }).update(updateData);
        }

        res.json({ success: true, message: 'Registro de asesorado exitoso', data: { nocontrol: alumno.nocontrol } });
    } catch (error) {
        console.error("Error en registro de asesorado:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

app.post('/api/register/tutor', uploadTutorAlumno.fields([{ name: 'foto', maxCount: 1 }, { name: 'cv', maxCount: 1 }]), async (req, res) => {
    try {
        const { nocontrol, clave, nombre, correo, telefono, carrera, semestre, materias } = req.body;

        if (!nocontrol || !clave || !materias || materias.length === 0) {
            return res.status(400).json({ success: false, message: 'Faltan datos obligatorios' });
        }

        const alumno = await knex('Alumnos').where({ nocontrol: nocontrol }).first();

        if (!alumno) {
            return res.status(404).json({ success: false, message: 'El número de control no existe en nuestros registros' });
        }

        if (String(alumno.clave) !== String(clave)) {
            return res.status(401).json({ success: false, message: 'Clave incorrecta' });
        }

        // Actualizar correo y teléfono en Alumnos si vienen en la petición
        await knex('Alumnos')
            .where({ idalumnos: alumno.idalumnos })
            .update({ correo: correo, telefono: telefono });

        // Rutas de archivos guardados por multer
        const urlFoto = req.files && req.files['foto'] ? `fotoPerfilT/${req.files['foto'][0].filename}` : null;
        const urlCv = req.files && req.files['cv'] ? `cv/${req.files['cv'][0].filename}` : null;

        // Registrar o actualizar en Tutores
        const tutor = await knex('Tutores').where({ idalumnos: alumno.idalumnos }).first();

        let materiasArr = [];
        try {
            materiasArr = JSON.parse(materias);
        } catch { materiasArr = Array.isArray(materias) ? materias : [materias]; }
        const materiasStr = materiasArr.join(',');

        let tutorId;
        if (tutor) {
            const updateData = { materias: materiasStr, status: 0 };
            if (urlFoto) updateData.url_foto_perfil = urlFoto;
            if (urlCv) updateData.url_cv = urlCv;
            if (telefono) updateData.telefono = telefono;

            await knex('Tutores')
                .where({ idalumnos: alumno.idalumnos })
                .update(updateData);
            tutorId = tutor.idTutores;
        } else {
            const [newId] = await knex('Tutores').insert({
                idalumnos: alumno.idalumnos,
                materias: materiasStr,
                url_foto_perfil: urlFoto,
                url_cv: urlCv,
                telefono: telefono || null
            });
            tutorId = newId;
        }

        if (tutorId) {
            for (const claveMateria of materiasArr) {
                const materiaRow = await knex('Materias').where({ clave: claveMateria }).first();
                if (materiaRow) {
                    const tutoriaExistente = await knex('Tutorias').where({ idtutor: tutorId, idclases: materiaRow.idclases }).first();
                    if (!tutoriaExistente) {
                        await knex('Tutorias').insert({
                            idtutor: tutorId,
                            idclases: materiaRow.idclases,
                            fecha_hora: new Date().toISOString()
                        });
                    }
                }
            }
        }

        res.json({ success: true, message: 'Registro de tutor exitoso' });
    } catch (error) {
        console.error("Error en registro de tutor:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

// ─── GET: Datos de maestro para prefill ──────────────────────────────────────
app.get('/api/maestro/:nocontrol', async (req, res) => {
    try {
        const { nocontrol } = req.params;
        const clave = req.query.clave;
        const maestro = await knex('Maestro')
            .where({ nocontrol: nocontrol })
            .select('idmaestro', 'nocontrol', 'nombre', 'apellidopat', 'apellidomat', 'correo', 'telefono', 'ultimoGrado_estudios', 'clave')
            .first();

        if (!maestro) {
            return res.status(404).json({ success: false, message: 'Maestro no encontrado en el sistema' });
        }

        if (clave && String(maestro.clave) !== String(clave)) {
            return res.status(401).json({ success: false, message: 'Clave incorrecta' });
        }

        const tutor = await knex('Tutores').where({ idmaestro: maestro.idmaestro }).first();

        let tutor_promedio = 0;
        let tutor_total_calificaciones = 0;
        if (tutor) {
            const stats = await knex('CalificacionesTutor')
                .where({ idtutor: tutor.idTutores })
                .select(knex.raw('AVG(calificacion) as promedio'), knex.raw('COUNT(calificacion) as total'))
                .first();
            if (stats && stats.total > 0) {
                tutor_promedio = Math.round(stats.promedio * 10) / 10;
                tutor_total_calificaciones = stats.total;
            }
        }

        const nombreCompleto = [maestro.apellidopat, maestro.apellidomat, maestro.nombre]
            .filter(Boolean).join(' ');

        res.json({
            success: true,
            data: {
                nocontrol: maestro.nocontrol,
                nombre: nombreCompleto,
                correo: maestro.correo,
                telefono: maestro.telefono,
                gradoEstudio: maestro.ultimoGrado_estudios,
                is_tutor: !!tutor,
                tutor_status: tutor ? tutor.status : null,
                promedio: tutor_promedio,
                total_calificaciones: tutor_total_calificaciones
            }
        });
    } catch (error) {
        console.error("Error al buscar maestro:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

// ─── POST: Registro de Tutor Maestro ─────────────────────────────────────────
app.post('/api/register/tutor_maestro',
    uploadTutorMaestro.fields([{ name: 'foto', maxCount: 1 }, { name: 'cv', maxCount: 1 }]),
    async (req, res) => {
        try {
            const { nocontrol, clave, telefono, grado_estudio, materias } = req.body;

            if (!nocontrol || !clave || !materias || materias.length === 0) {
                return res.status(400).json({ success: false, message: 'Faltan datos obligatorios (nocontrol, clave o materias)' });
            }

            // Buscar maestro
            const maestro = await knex('Maestro').where({ nocontrol }).first();
            if (!maestro) {
                return res.status(404).json({ success: false, message: 'El número de control no existe en nuestros registros' });
            }

            if (String(maestro.clave) !== String(clave)) {
                return res.status(401).json({ success: false, message: 'Clave incorrecta' });
            }

            // Verificar si ya está registrado como tutor
            const tutorExistente = await knex('Tutores').where({ idmaestro: maestro.idmaestro }).first();
            if (tutorExistente && tutorExistente.status === 0) {
                return res.status(409).json({ success: false, message: 'Este maestro ya está registrado y activo como tutor' });
            }

            // Rutas de archivos guardados por multer
            const urlFoto = req.files && req.files['foto']
                ? `fotoPerfilT/${req.files['foto'][0].filename}`
                : null;
            const urlCv = req.files && req.files['cv']
                ? `cv/${req.files['cv'][0].filename}`
                : null;

            // Parsear materias (viene como JSON string desde el frontend)
            let materiasArr = [];
            try {
                materiasArr = JSON.parse(materias);
            } catch { materiasArr = Array.isArray(materias) ? materias : [materias]; }
            const materiasStr = materiasArr.join(',');

            // Actualizar datos del maestro
            await knex('Maestro').where({ idmaestro: maestro.idmaestro }).update({
                telefono: telefono || maestro.telefono,
                ultimoGrado_estudios: grado_estudio || maestro.ultimoGrado_estudios
            });

            let tutorId;
            if (tutorExistente) {
                await knex('Tutores').where({ idmaestro: maestro.idmaestro }).update({
                    materias: materiasStr,
                    url_foto_perfil: urlFoto || tutorExistente.url_foto_perfil,
                    url_cv: urlCv || tutorExistente.url_cv,
                    telefono: telefono || tutorExistente.telefono,
                    status: 0
                });
                tutorId = tutorExistente.idTutores;
            } else {
                const [newId] = await knex('Tutores').insert({
                    idmaestro: maestro.idmaestro,
                    idalumnos: null,
                    materias: materiasStr,
                    url_foto_perfil: urlFoto,
                    url_cv: urlCv,
                    telefono: telefono || null
                });
                tutorId = newId;
            }

            if (tutorId) {
                for (const claveMateria of materiasArr) {
                    const materiaRow = await knex('Materias').where({ clave: claveMateria }).first();
                    if (materiaRow) {
                        await knex('Tutorias').insert({
                            idtutor: tutorId,
                            idclases: materiaRow.idclases,
                            fecha_hora: new Date().toISOString()
                        });
                    }
                }
            }

            res.json({ success: true, message: 'Registro de tutor maestro exitoso' });
        } catch (error) {
            console.error("Error en registro de tutor maestro:", error);
            res.status(500).json({ success: false, message: 'Error interno en el servidor' });
        }
    }
);

app.get('/api/alumnos/:nocontrol', async (req, res) => {
    try {
        const { nocontrol } = req.params;
        const clave = req.query.clave;
        const alumno = await knex('Alumnos')
            .leftJoin('Licenciaturas', 'Alumnos.idlicenciaturas', 'Licenciaturas.idlicenciaturas')
            .where({ nocontrol: nocontrol })
            .select('Alumnos.*', 'Licenciaturas.nombre_carrera')
            .first();

        if (alumno) {
            if (clave && String(alumno.clave) !== String(clave)) {
                return res.status(401).json({ success: false, message: 'Clave incorrecta' });
            }

            const asesorado = await knex('Asesorados').where({ idalumnos: alumno.idalumnos }).first();
            const tutor = await knex('Tutores').where({ idalumnos: alumno.idalumnos }).first();

            let tutor_promedio = 0;
            let tutor_total_calificaciones = 0;
            if (tutor) {
                const stats = await knex('CalificacionesTutor')
                    .where({ idtutor: tutor.idTutores })
                    .select(knex.raw('AVG(calificacion) as promedio'), knex.raw('COUNT(calificacion) as total'))
                    .first();
                if (stats && stats.total > 0) {
                    tutor_promedio = Math.round(stats.promedio * 10) / 10;
                    tutor_total_calificaciones = stats.total;
                }
            }

            res.json({
                success: true,
                data: {
                    ...alumno,
                    is_asesorado: !!asesorado,
                    asesorado_status: asesorado ? asesorado.status : null,
                    is_tutor: !!tutor,
                    tutor_status: tutor ? tutor.status : null,
                    promedio: tutor_promedio,
                    total_calificaciones: tutor_total_calificaciones
                }
            });
        } else {
            res.status(404).json({ success: false, message: 'Alumno no encontrado' });
        }
    } catch (error) {
        console.error("Error al buscar alumno:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

app.get('/api/planes-estudio', async (req, res) => {
    try {
        const materias = await knex('Materias')
            .join('Licenciaturas', 'Materias.idlicenciaturas', '=', 'Licenciaturas.idlicenciaturas')
            .select('Materias.materia', 'Materias.clave', 'Materias.semestre', 'Licenciaturas.nombre_carrera as carrera');

        const planesEstudio = {};

        materias.forEach(row => {
            // Unify case based on frontend expectations if necessary, 
            // but Licenciaturas table has exact string values we can use.
            const carrera = row.carrera.toLowerCase() === 'arquitectura' ? 'Licenciatura en arquitectura' : row.carrera;

            if (!planesEstudio[carrera]) {
                planesEstudio[carrera] = {};
            }
            if (!planesEstudio[carrera][row.semestre]) {
                planesEstudio[carrera][row.semestre] = [];
            }
            planesEstudio[carrera][row.semestre].push({ nombre: row.materia, clave: row.clave });
        });

        res.json({ success: true, data: planesEstudio });
    } catch (error) {
        console.error("Error al obtener planes de estudio:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

app.get('/api/tutorias', async (req, res) => {
    try {
        let tutoriasQuery = knex('Tutorias')
            .join('Tutores', 'Tutorias.idtutor', '=', 'Tutores.idTutores')
            .join('Materias', 'Tutorias.idclases', '=', 'Materias.idclases')
            .leftJoin('Maestro', 'Tutores.idmaestro', '=', 'Maestro.idmaestro')
            .leftJoin('Alumnos', 'Tutores.idalumnos', '=', 'Alumnos.idalumnos')
            .leftJoin('Licenciaturas', 'Alumnos.idlicenciaturas', '=', 'Licenciaturas.idlicenciaturas')
            .select(
                'Tutorias.idtutoria',
                'Materias.materia',
                'Materias.clave',
                'Tutorias.fecha_hora',
                'Tutores.idTutores as id_tutor',
                'Tutores.url_cv',
                'Tutores.url_foto_perfil',
                'Alumnos.correo as alumno_correo',
                'Alumnos.telefono as alumno_telefono',
                'Licenciaturas.nombre_carrera as alumno_carrera',
                'Alumnos.semestre as alumno_semestre',
                'Maestro.correo as maestro_correo',
                'Maestro.telefono as maestro_telefono',
                'Maestro.ultimoGrado_estudios as maestro_grado',
                knex.raw("COALESCE(Maestro.nombre || ' ' || Maestro.apellidopat, Alumnos.nombre || ' ' || Alumnos.apellidopat) as tutor_nombre"),
                knex.raw("(SELECT ROUND(AVG(calificacion), 1) FROM CalificacionesTutor WHERE idtutor = Tutores.idTutores) as tutor_promedio"),
                knex.raw("(SELECT COUNT(calificacion) FROM CalificacionesTutor WHERE idtutor = Tutores.idTutores) as tutor_total_calificaciones")
            )
            .where('Tutores.status', 0);

        // Apply filtering depending on role
        const token = req.cookies.token;
        if (token) {
            try {
                const decoded = jwt.verify(token, SECRET_KEY);
                if (decoded.role === 'asesorado') {
                    const alumno = await knex('Alumnos').where({ idalumnos: decoded.id }).first();
                    if (alumno) {
                        tutoriasQuery = tutoriasQuery
                            .where('Materias.idlicenciaturas', alumno.idlicenciaturas)
                            .andWhere('Materias.semestre', alumno.semestre);
                    }
                } else if (decoded.role === 'tutor') {
                    let tutor;
                    if (decoded.isMaestro) {
                        tutor = await knex('Tutores').where({ idmaestro: decoded.id }).first();
                    } else {
                        tutor = await knex('Tutores').where({ idalumnos: decoded.id }).first();
                    }
                    if (tutor) {
                        tutoriasQuery = tutoriasQuery.where('Tutorias.idtutor', tutor.idTutores);
                    }
                }
            } catch (err) { }
        }

        const tutorias = await tutoriasQuery;
        res.json({ success: true, data: tutorias });
    } catch (error) {
        console.error("Error al obtener tutorías:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

app.post('/api/tutorias/:id/draft-solicitar', async (req, res) => {
    try {
        const token = req.cookies.token;
        if (!token) return res.status(401).json({ success: false, message: 'No autenticado. Por favor inicie sesión.' });

        let decoded;
        try {
            decoded = jwt.verify(token, SECRET_KEY);
        } catch (e) {
            return res.status(401).json({ success: false, message: 'Sesión inválida o expirada.' });
        }

        const { id } = req.params;
        const { temas } = req.body;

        const asesorado = await knex('Asesorados').where({ idalumnos: decoded.id }).first();
        if (!asesorado) return res.status(403).json({ success: false, message: 'No estás registrado como asesorado.' });

        const tutoriaInfo = await knex('Tutorias')
            .join('Materias', 'Tutorias.idclases', 'Materias.idclases')
            .where('Tutorias.idtutoria', id)
            .select('Materias.materia')
            .first();

        if (!tutoriaInfo) return res.status(404).json({ success: false, message: 'Tutoría no encontrada' });

        const alumnoSolicitante = await knex('Alumnos')
            .leftJoin('Licenciaturas', 'Alumnos.idlicenciaturas', 'Licenciaturas.idlicenciaturas')
            .where({ 'Alumnos.idalumnos': decoded.id })
            .select('Alumnos.nombre', 'Alumnos.apellidopat', 'Alumnos.semestre', 'Licenciaturas.nombre_carrera')
            .first();

        const nombreSolicitante = `${alumnoSolicitante.nombre} ${alumnoSolicitante.apellidopat}`;

        const draft = await redactarCorreoSolicitud({
            licenciatura: alumnoSolicitante.nombre_carrera || 'No especificada',
            semestre: alumnoSolicitante.semestre || 'No especificado',
            materia: tutoriaInfo.materia,
            alumno: nombreSolicitante,
            observacionAsesorado: temas.trim()
        });

        res.json({ success: true, draft });
    } catch (error) {
        console.error("Error al generar borrador de tutoría:", error);
        res.status(500).json({ success: false, message: 'Error interno al generar borrador' });
    }
});

app.post('/api/tutorias/:id/solicitar', async (req, res) => {
    try {
        const token = req.cookies.token;
        if (!token) return res.status(401).json({ success: false, message: 'No autenticado. Por favor inicie sesión.' });

        let decoded;
        try {
            decoded = jwt.verify(token, SECRET_KEY);
        } catch (e) {
            return res.status(401).json({ success: false, message: 'Sesión inválida o expirada.' });
        }

        const { id } = req.params;
        const { temas, mensajeAIGenerado } = req.body;

        const asesorado = await knex('Asesorados').where({ idalumnos: decoded.id }).first();
        if (!asesorado) {
            return res.status(403).json({ success: false, message: 'No estás registrado como asesorado.' });
        }

        const tutoria = await knex('Tutorias').where({ idtutoria: id }).first();
        if (!tutoria) {
            return res.status(404).json({ success: false, message: 'Tutoría no encontrada' });
        }

        // Verificar si ya existe una solicitud para evitar spam
        const existingRequest = await knex('asesoria')
            .where({ idtutoria: id, idasesorados: asesorado.idasesorados })
            .first();
            
        if (existingRequest) {
            return res.status(400).json({ success: false, message: 'Ya has enviado una solicitud para esta tutoría.' });
        }

        // Insertar registro en la tabla asesoria
        await knex('asesoria').insert({
            idtutoria: id,
            idasesorados: asesorado.idasesorados,
            observacionAsesorado: temas.trim(),
            status: 0
        });

        // Fetch tutor's email and materia
        const tutoriaInfo = await knex('Tutorias')
            .join('Tutores', 'Tutorias.idtutor', 'Tutores.idTutores')
            .leftJoin('Maestro', 'Tutores.idmaestro', 'Maestro.idmaestro')
            .leftJoin('Alumnos', 'Tutores.idalumnos', 'Alumnos.idalumnos')
            .where('Tutorias.idtutoria', id)
            .select(
                'Maestro.correo as maestro_correo',
                'Alumnos.correo as alumno_correo'
            )
            .first();

        const tutorEmail = tutoriaInfo.maestro_correo || tutoriaInfo.alumno_correo;

        if (tutorEmail && mensajeAIGenerado) {
            enviarCorreo(tutorEmail, 'Nueva solicitud de asesoría', mensajeAIGenerado);
        }

        res.json({ success: true, message: 'Tutoría solicitada exitosamente' });
    } catch (error) {
        console.error("Error al solicitar tutoría:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

// Nuevo endpoint para que el tutor vea las solicitudes de sus alumnos
app.get('/api/tutor/solicitudes', async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        const isMaestro = req.user.isMaestro;

        if (role !== 'tutor') {
            return res.status(403).json({ success: false, message: 'Acceso denegado' });
        }

        let tutor;
        if (isMaestro) {
            tutor = await knex('Tutores').where({ idmaestro: userId }).first();
        } else {
            tutor = await knex('Tutores').where({ idalumnos: userId }).first();
        }

        if (!tutor) {
            return res.status(404).json({ success: false, message: 'Tutor no encontrado' });
        }

        const solicitudes = await knex('asesoria')
            .join('Tutorias', 'asesoria.idtutoria', 'Tutorias.idtutoria')
            .join('Materias', 'Tutorias.idclases', 'Materias.idclases')
            .join('Asesorados', 'asesoria.idasesorados', 'Asesorados.idasesorados')
            .join('Alumnos', 'Asesorados.idalumnos', 'Alumnos.idalumnos')
            .where('Tutorias.idtutor', tutor.idTutores)
            .select(
                'asesoria.idAsesoria',
                'asesoria.observacionAsesorado',
                'asesoria.observacionTutor',
                'asesoria.status',
                'Tutorias.fecha_hora',
                'Materias.materia',
                'Materias.clave',
                'Alumnos.nombre',
                'Alumnos.apellidopat',
                'Alumnos.apellidomat',
                'Alumnos.nocontrol',
                'Asesorados.url_foto_perfil',
                'Alumnos.correo',
                'Asesorados.telefono as telefono_asesorado',
                'Alumnos.telefono as telefono_alumno'
            );

        res.json({ success: true, data: solicitudes });
    } catch (error) {
        console.error("Error al obtener solicitudes del tutor:", error);
        res.status(500).json({ success: false, message: 'Error interno' });
    }
});

// Endpoint para que el asesorado vea sus solicitudes
app.get('/api/asesorado/solicitudes', async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;

        if (role !== 'asesorado') {
            return res.status(403).json({ success: false, message: 'Acceso denegado' });
        }

        const asesorado = await knex('Asesorados').where({ idalumnos: userId }).first();
        if (!asesorado) {
            return res.status(404).json({ success: false, message: 'Asesorado no encontrado' });
        }

        const solicitudes = await knex('asesoria')
            .join('Tutorias', 'asesoria.idtutoria', 'Tutorias.idtutoria')
            .join('Materias', 'Tutorias.idclases', 'Materias.idclases')
            .join('Tutores', 'Tutorias.idtutor', 'Tutores.idTutores')
            .leftJoin('Maestro', 'Tutores.idmaestro', 'Maestro.idmaestro')
            .leftJoin('Alumnos', 'Tutores.idalumnos', 'Alumnos.idalumnos')
            .where('asesoria.idasesorados', asesorado.idasesorados)
            .select(
                'asesoria.idAsesoria',
                'asesoria.observacionAsesorado',
                'asesoria.observacionTutor',
                'asesoria.status',
                'Tutorias.fecha_hora',
                'Materias.materia',
                'Materias.clave',
                knex.raw("COALESCE(Maestro.nombre || ' ' || Maestro.apellidopat, Alumnos.nombre || ' ' || Alumnos.apellidopat) as tutor_nombre"),
                'Tutores.url_foto_perfil',
                knex.raw(`(SELECT ROUND(AVG(calificacion), 1) FROM CalificacionesTutor WHERE idtutor = Tutores.idTutores) as promedio`),
                knex.raw(`(SELECT COUNT(calificacion) FROM CalificacionesTutor WHERE idtutor = Tutores.idTutores) as total_calificaciones`)
            );

        res.json({ success: true, data: solicitudes });
    } catch (error) {
        console.error("Error al obtener solicitudes del asesorado:", error);
        res.status(500).json({ success: false, message: 'Error interno' });
    }
});

// Endpoint para generar borrador de aceptar
app.post('/api/asesorias/:idAsesoria/draft-aceptar', async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        const { idAsesoria } = req.params;

        if (role !== 'tutor') return res.status(403).json({ success: false, message: 'Acceso denegado' });

        let tutorNombre = 'Tutor';
        if (req.user.isMaestro) {
            const m = await knex('Maestro').where({ idmaestro: userId }).first();
            if (m) tutorNombre = `${m.nombre} ${m.apellidopat}`;
        } else {
            const a = await knex('Alumnos').where({ idalumnos: userId }).first();
            if (a) tutorNombre = `${a.nombre} ${a.apellidopat}`;
        }

        const asesoriaInfo = await knex('asesoria')
            .join('Tutorias', 'asesoria.idtutoria', 'Tutorias.idtutoria')
            .join('Materias', 'Tutorias.idclases', 'Materias.idclases')
            .where('asesoria.idAsesoria', idAsesoria)
            .select('Materias.materia', 'asesoria.observacionAsesorado')
            .first();

        if (!asesoriaInfo) return res.status(404).json({ success: false, message: 'Asesoría no encontrada' });

        const draft = await redactarCorreoRespuesta({
            estado: 'Aceptada',
            materia: asesoriaInfo.materia,
            tutor: tutorNombre,
            observacionTutor: '',
            observacionAsesorado: asesoriaInfo.observacionAsesorado
        });

        res.json({ success: true, draft });
    } catch (error) {
        console.error("Error al generar borrador de aceptar:", error);
        res.status(500).json({ success: false, message: 'Error interno' });
    }
});

// Endpoint para aceptar asesoría
app.post('/api/asesorias/:idAsesoria/aceptar', async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        const { idAsesoria } = req.params;
        const { mensajeAIGenerado } = req.body;

        if (role !== 'tutor') {
            return res.status(403).json({ success: false, message: 'Acceso denegado' });
        }

        await knex('asesoria').where({ idAsesoria }).update({ status: 1 });

        const asesoriaInfo = await knex('asesoria')
            .join('Asesorados', 'asesoria.idasesorados', 'Asesorados.idasesorados')
            .join('Alumnos', 'Asesorados.idalumnos', 'Alumnos.idalumnos')
            .where('asesoria.idAsesoria', idAsesoria)
            .select('Alumnos.correo')
            .first();

        if (asesoriaInfo && asesoriaInfo.correo && mensajeAIGenerado) {
            enviarCorreo(asesoriaInfo.correo, 'Asesoría Aceptada', mensajeAIGenerado);
        }

        res.json({ success: true, message: 'Asesoría aceptada' });
    } catch (error) {
        console.error("Error al aceptar asesoría:", error);
        res.status(500).json({ success: false, message: 'Error interno' });
    }
});

// Endpoint para generar borrador de rechazar
app.post('/api/asesorias/:idAsesoria/draft-rechazar', async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        const { idAsesoria } = req.params;
        const { observacionTutor } = req.body;

        if (role !== 'tutor') return res.status(403).json({ success: false, message: 'Acceso denegado' });

        let tutorNombre = 'Tutor';
        if (req.user.isMaestro) {
            const m = await knex('Maestro').where({ idmaestro: userId }).first();
            if (m) tutorNombre = `${m.nombre} ${m.apellidopat}`;
        } else {
            const a = await knex('Alumnos').where({ idalumnos: userId }).first();
            if (a) tutorNombre = `${a.nombre} ${a.apellidopat}`;
        }

        const asesoriaInfo = await knex('asesoria')
            .join('Tutorias', 'asesoria.idtutoria', 'Tutorias.idtutoria')
            .join('Materias', 'Tutorias.idclases', 'Materias.idclases')
            .where('asesoria.idAsesoria', idAsesoria)
            .select('Materias.materia', 'asesoria.observacionAsesorado')
            .first();

        if (!asesoriaInfo) return res.status(404).json({ success: false, message: 'Asesoría no encontrada' });

        const draft = await redactarCorreoRespuesta({
            estado: 'Rechazada',
            materia: asesoriaInfo.materia,
            tutor: tutorNombre,
            observacionTutor: observacionTutor || 'Ninguna',
            observacionAsesorado: asesoriaInfo.observacionAsesorado
        });

        res.json({ success: true, draft });
    } catch (error) {
        console.error("Error al generar borrador de rechazar:", error);
        res.status(500).json({ success: false, message: 'Error interno' });
    }
});

// Endpoint para rechazar asesoría
app.post('/api/asesorias/:idAsesoria/rechazar', async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        const { idAsesoria } = req.params;
        const { observacionTutor, mensajeAIGenerado } = req.body;

        if (role !== 'tutor') {
            return res.status(403).json({ success: false, message: 'Acceso denegado' });
        }

        await knex('asesoria').where({ idAsesoria }).update({ status: 2, observacionTutor: observacionTutor || '' });

        const asesoriaInfo = await knex('asesoria')
            .join('Asesorados', 'asesoria.idasesorados', 'Asesorados.idasesorados')
            .join('Alumnos', 'Asesorados.idalumnos', 'Alumnos.idalumnos')
            .where('asesoria.idAsesoria', idAsesoria)
            .select('Alumnos.correo')
            .first();

        if (asesoriaInfo && asesoriaInfo.correo && mensajeAIGenerado) {
            enviarCorreo(asesoriaInfo.correo, 'Asesoría Rechazada', mensajeAIGenerado);
        }

        res.json({ success: true, message: 'Asesoría rechazada' });
    } catch (error) {
        console.error("Error al rechazar asesoría:", error);
        res.status(500).json({ success: false, message: 'Error interno' });
    }
});

app.post('/api/me/status', async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        const isMaestro = req.user.isMaestro;
        const { newStatus } = req.body; // 0 = active, 1 = inactive

        if (newStatus !== 0 && newStatus !== 1) {
            return res.status(400).json({ success: false, message: 'Estado no válido' });
        }

        if (role === 'tutor') {
            if (isMaestro) {
                await knex('Tutores').where({ idmaestro: userId }).update({ status: newStatus });
            } else {
                await knex('Tutores').where({ idalumnos: userId }).update({ status: newStatus });
            }

            if (newStatus === 1) {
                // Auto-rechazar solicitudes pendientes
                const tutor = isMaestro ?
                    await knex('Tutores').where({ idmaestro: userId }).first() :
                    await knex('Tutores').where({ idalumnos: userId }).first();

                if (tutor) {
                    await knex('asesoria')
                        .whereIn('idtutoria', knex('Tutorias').where('idtutor', tutor.idTutores).select('idtutoria'))
                        .andWhere('status', 0)
                        .update({ status: 2, observacionTutor: 'Tutor dado de baja de la plataforma automáticamente.' });
                }
            }
        } else if (role === 'asesorado') {
            await knex('Asesorados').where({ idalumnos: userId }).update({ status: newStatus });

            if (newStatus === 1) {
                const asesorado = await knex('Asesorados').where({ idalumnos: userId }).first();
                if (asesorado) {
                    await knex('asesoria')
                        .where({ idasesorados: asesorado.idasesorados, status: 0 })
                        .update({ status: 2, observacionTutor: 'Asesorado dado de baja de la plataforma automáticamente.' });
                }
            }
        }

        res.json({ success: true, message: 'Estado actualizado correctamente' });
    } catch (error) {
        console.error("Error al actualizar estado:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

app.get('/api/me', async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        const isMaestro = req.user.isMaestro;

        let materiasInteresStr = '';
        let materiasSemestre = [];
        let urlFotoPerfil = null;
        let telefonoRol = null;
        let userStatus = 0;

        let calificacion_promedio = 0;
        let total_calificaciones = 0;

        if (role === 'asesorado') {
            const asesorado = await knex('Asesorados').where({ idalumnos: userId }).first();
            if (asesorado) {
                materiasInteresStr = asesorado.materias;
                urlFotoPerfil = asesorado.url_foto_perfil;
                telefonoRol = asesorado.telefono;
                userStatus = asesorado.status || 0;
            }
        } else if (role === 'tutor') {
            let tutor;
            if (isMaestro) {
                tutor = await knex('Tutores').where({ idmaestro: userId }).first();
            } else {
                tutor = await knex('Tutores').where({ idalumnos: userId }).first();
            }
            if (tutor) {
                materiasInteresStr = tutor.materias;
                urlFotoPerfil = tutor.url_foto_perfil;
                telefonoRol = tutor.telefono;
                userStatus = tutor.status || 0;
                
                const stats = await knex('CalificacionesTutor')
                    .where({ idtutor: tutor.idTutores })
                    .select(knex.raw('AVG(calificacion) as promedio'), knex.raw('COUNT(calificacion) as total'))
                    .first();
                if (stats && stats.total > 0) {
                    calificacion_promedio = Math.round(stats.promedio * 10) / 10;
                    total_calificaciones = stats.total;
                }
            }
        }

        if (!isMaestro) {
            const alumno = await knex('Alumnos').where({ idalumnos: userId }).first();
            if (alumno && alumno.idlicenciaturas && alumno.semestre) {
                const materias = await knex('Materias')
                    .where({ idlicenciaturas: alumno.idlicenciaturas, semestre: alumno.semestre })
                    .select('materia as nombre', 'clave');
                materiasSemestre = materias;
            }
        }

        let userInfo = {};
        if (isMaestro) {
            const maestroInfo = await knex('Maestro').where({ idmaestro: userId }).first();
            if (maestroInfo) {
                userInfo = { nombre: `${maestroInfo.nombre} ${maestroInfo.apellidopat}`, nocontrol: maestroInfo.nocontrol, correo: maestroInfo.correo, telefono: telefonoRol || maestroInfo.telefono };
            }
        } else {
            const alumnoInfo = await knex('Alumnos').where({ idalumnos: userId }).first();
            if (alumnoInfo) {
                userInfo = { nombre: `${alumnoInfo.nombre} ${alumnoInfo.apellidopat}`, nocontrol: alumnoInfo.nocontrol, correo: alumnoInfo.correo, telefono: telefonoRol || alumnoInfo.telefono };
            }
        }

        let materiasInteresArr = materiasInteresStr ? materiasInteresStr.split(',') : [];

        // Validar y corregir materias de interés si es asesorado
        if (role === 'asesorado' && materiasSemestre.length > 0) {
            const validClaves = materiasSemestre.map(m => m.clave);
            let invalidDetected = false;
            for (let clave of materiasInteresArr) {
                if (!validClaves.includes(clave)) {
                    invalidDetected = true;
                    break;
                }
            }

            if (invalidDetected) {
                // Borrar las inválidas y poner la primera del semestre actual
                materiasInteresArr = [materiasSemestre[0].clave];
                await knex('Asesorados').where({ idalumnos: userId }).update({ materias: materiasInteresArr[0] });
            }
        }

        res.json({
            success: true,
            data: {
                user: { id: userId, ...userInfo, role, isMaestro, url_foto_perfil: urlFotoPerfil, status: userStatus, promedio: calificacion_promedio, total_calificaciones: total_calificaciones },
                materias_interes: materiasInteresArr,
                materias_semestre: materiasSemestre
            }
        });
    } catch (error) {
        console.error("Error al obtener perfil:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

app.put('/api/me/tutor/materias', async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        const isMaestro = req.user.isMaestro;

        if (role !== 'tutor') {
            return res.status(403).json({ success: false, message: 'Acceso denegado' });
        }

        const { materias } = req.body;
        if (!Array.isArray(materias)) {
            return res.status(400).json({ success: false, message: 'Las materias deben ser un arreglo' });
        }

        let tutor;
        if (isMaestro) {
            tutor = await knex('Tutores').where({ idmaestro: userId }).first();
        } else {
            tutor = await knex('Tutores').where({ idalumnos: userId }).first();
        }

        if (!tutor) {
            return res.status(404).json({ success: false, message: 'Tutor no encontrado' });
        }

        const materiasStr = materias.join(',');
        await knex('Tutores').where({ idTutores: tutor.idTutores }).update({ materias: materiasStr });

        // Sincronizar Tutorias
        const oldMaterias = tutor.materias ? tutor.materias.split(',') : [];
        const addedMaterias = materias.filter(m => !oldMaterias.includes(m));
        const removedMaterias = oldMaterias.filter(m => !materias.includes(m));

        // Insert new ones
        for (const claveMateria of addedMaterias) {
            const materiaRow = await knex('Materias').where({ clave: claveMateria }).first();
            if (materiaRow) {
                const tutoriaExistente = await knex('Tutorias').where({ idtutor: tutor.idTutores, idclases: materiaRow.idclases }).first();
                if (!tutoriaExistente) {
                    await knex('Tutorias').insert({
                        idtutor: tutor.idTutores,
                        idclases: materiaRow.idclases,
                        fecha_hora: new Date().toISOString()
                    });
                }
            }
        }

        // Delete removed ones (only if estado is 'Disponible')
        for (const claveMateria of removedMaterias) {
            const materiaRow = await knex('Materias').where({ clave: claveMateria }).first();
            if (materiaRow) {
                await knex('Tutorias')
                    .where({ idtutor: tutor.idTutores, idclases: materiaRow.idclases })
                    .del();
            }
        }

        res.json({ success: true, message: 'Materias actualizadas exitosamente' });
    } catch (error) {
        console.error("Error al actualizar materias del tutor:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

app.put('/api/me/asesorado/materias', async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;

        if (role !== 'asesorado') {
            return res.status(403).json({ success: false, message: 'Acceso denegado' });
        }

        const { materias } = req.body;
        if (!Array.isArray(materias)) {
            return res.status(400).json({ success: false, message: 'Las materias deben ser un arreglo' });
        }

        const asesorado = await knex('Asesorados').where({ idalumnos: userId }).first();

        if (!asesorado) {
            return res.status(404).json({ success: false, message: 'Asesorado no encontrado' });
        }

        const materiasStr = materias.join(',');
        await knex('Asesorados').where({ idalumnos: userId }).update({ materias: materiasStr });

        res.json({ success: true, message: 'Áreas de oportunidad actualizadas exitosamente' });
    } catch (error) {
        console.error("Error al actualizar materias del asesorado:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

// Endpoint para editar perfil general (Foto y teléfono)
const uploadPerfil = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => {
            const role = req.user && req.user.role === 'tutor' ? 'fotoPerfilT' : 'fotoPerfilA';
            cb(null, path.join(__dirname, 'private', role));
        },
        filename: (req, file, cb) => {
            const ext = path.extname(file.originalname);
            cb(null, `pf${req.user.nocontrol}${ext}`);
        }
    })
});

app.post('/api/me/perfil', uploadPerfil.single('foto'), async (req, res) => {
    try {
        const userId = req.user.id;
        const isMaestro = req.user.isMaestro;
        const role = req.user.role;

        const { telefono } = req.body;

        const urlFoto = req.file ? (role === 'tutor' ? `fotoPerfilT/${req.file.filename}` : `fotoPerfilA/${req.file.filename}`) : null;

        if (urlFoto) {
            // Eliminar foto anterior si la extensión es diferente
            let oldUrlFoto = null;
            if (role === 'asesorado') {
                const row = await knex('Asesorados').where({ idalumnos: userId }).first();
                if (row) oldUrlFoto = row.url_foto_perfil;
            } else if (role === 'tutor') {
                if (isMaestro) {
                    const row = await knex('Tutores').where({ idmaestro: userId }).first();
                    if (row) oldUrlFoto = row.url_foto_perfil;
                } else {
                    const row = await knex('Tutores').where({ idalumnos: userId }).first();
                    if (row) oldUrlFoto = row.url_foto_perfil;
                }
            }

            if (oldUrlFoto && oldUrlFoto !== urlFoto) {
                const oldFilePath = path.join(__dirname, 'private', oldUrlFoto);
                if (fs.existsSync(oldFilePath)) {
                    fs.unlinkSync(oldFilePath);
                }
            }
        }

        const updateData = {};
        if (telefono) updateData.telefono = telefono;
        if (urlFoto) updateData.url_foto_perfil = urlFoto;

        if (Object.keys(updateData).length === 0) {
            return res.status(400).json({ success: false, message: 'No hay datos para actualizar' });
        }

        if (role === 'asesorado') {
            await knex('Asesorados').where({ idalumnos: userId }).update(updateData);
        } else if (role === 'tutor') {
            if (isMaestro) {
                await knex('Tutores').where({ idmaestro: userId }).update(updateData);
            } else {
                await knex('Tutores').where({ idalumnos: userId }).update(updateData);
            }
        } else {
            return res.status(403).json({ success: false, message: 'Rol no válido para actualizar perfil' });
        }

        res.json({ success: true, message: 'Perfil actualizado exitosamente' });
    } catch (error) {
        console.error("Error al actualizar el perfil:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

// ─── Endpoints de Chat y Ciclo de Vida de Asesoría ───────────────────────────

// Subir archivo al chat
app.post('/api/chat/upload', authMiddleware, (req, res, next) => {
    uploadChat.single('file')(req, res, (err) => {
        if (err) {
            return res.status(400).json({ success: false, message: err.message });
        }
        if (!req.file) {
            return res.status(400).json({ success: false, message: 'No se subió ningún archivo' });
        }
        const url = `chatUploads/${req.file.filename}`;
        res.json({ success: true, url });
    });
});

// Finalizar una asesoría
app.post('/api/asesorias/:idAsesoria/finalizar', authMiddleware, async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        const { idAsesoria } = req.params;

        if (role !== 'tutor') {
            return res.status(403).json({ success: false, message: 'Sólo el tutor puede finalizar la asesoría' });
        }

        await knex('asesoria').where({ idAsesoria }).update({ status: 3 });
        
        io.to(`asesoria_${idAsesoria}`).emit('asesoria_finalizada', { idAsesoria });
        
        res.json({ success: true, message: 'Asesoría finalizada/archivada correctamente.' });
    } catch (error) {
        console.error("Error al finalizar asesoría:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

// Calificar una asesoría
app.post('/api/asesorias/:idAsesoria/calificar', authMiddleware, async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        const { idAsesoria } = req.params;
        const { calificacion } = req.body;

        if (role !== 'asesorado') {
            return res.status(403).json({ success: false, message: 'Sólo el asesorado puede calificar la asesoría' });
        }

        const cal = parseInt(calificacion);
        if (isNaN(cal) || cal < 1 || cal > 5) {
            return res.status(400).json({ success: false, message: 'Calificación inválida. Debe ser un número del 1 al 5.' });
        }

        const asesorado = await knex('Asesorados').where({ idalumnos: userId }).first();
        if (!asesorado) return res.status(403).json({ success: false, message: 'No estás registrado como asesorado.' });

        const asesoria = await knex('asesoria')
            .join('Tutorias', 'asesoria.idtutoria', 'Tutorias.idtutoria')
            .where('asesoria.idAsesoria', idAsesoria)
            .select('asesoria.idasesorados', 'Tutorias.idtutor', 'asesoria.status')
            .first();

        if (!asesoria) return res.status(404).json({ success: false, message: 'Asesoría no encontrada.' });
        if (asesoria.idasesorados !== asesorado.idasesorados) return res.status(403).json({ success: false, message: 'No tienes permiso para calificar esta asesoría.' });
        if (asesoria.status !== 3) return res.status(400).json({ success: false, message: 'La asesoría debe estar finalizada para ser calificada.' });

        const existing = await knex('CalificacionesTutor').where({ idAsesoria }).first();
        if (existing) return res.status(400).json({ success: false, message: 'Esta asesoría ya ha sido calificada.' });

        await knex('CalificacionesTutor').insert({
            idAsesoria: idAsesoria,
            idtutor: asesoria.idtutor,
            idasesorados: asesorado.idasesorados,
            calificacion: cal
        });

        res.json({ success: true, message: 'Calificación guardada correctamente.' });
    } catch (error) {
        console.error("Error al calificar asesoría:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

// Obtener chats activos (status = 1)
app.get('/api/chat/list', authMiddleware, async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        
        let chats = [];
        if (role === 'tutor') {
            const tutor = await knex('Tutores').where(req.user.isMaestro ? { idmaestro: userId } : { idalumnos: userId }).first();
            if (tutor) {
                chats = await knex('asesoria')
                    .join('Tutorias', 'asesoria.idtutoria', 'Tutorias.idtutoria')
                    .join('Materias', 'Tutorias.idclases', 'Materias.idclases')
                    .join('Asesorados', 'asesoria.idasesorados', 'Asesorados.idasesorados')
                    .join('Alumnos as a_asesorado', 'Asesorados.idalumnos', 'a_asesorado.idalumnos')
                    .where('Tutorias.idtutor', tutor.idTutores)
                    .andWhere('asesoria.status', 1)
                    .select('asesoria.idAsesoria', 'Materias.materia', 'a_asesorado.nombre as a_nombre', 'a_asesorado.apellidopat as a_apellido');
            }
        } else if (role === 'asesorado') {
            const asesorado = await knex('Asesorados').where({ idalumnos: userId }).first();
            if (asesorado) {
                chats = await knex('asesoria')
                    .join('Tutorias', 'asesoria.idtutoria', 'Tutorias.idtutoria')
                    .join('Materias', 'Tutorias.idclases', 'Materias.idclases')
                    .join('Tutores', 'Tutorias.idtutor', 'Tutores.idTutores')
                    .leftJoin('Maestro', 'Tutores.idmaestro', 'Maestro.idmaestro')
                    .leftJoin('Alumnos as a_tutor', 'Tutores.idalumnos', 'a_tutor.idalumnos')
                    .where('asesoria.idasesorados', asesorado.idasesorados)
                    .andWhere('asesoria.status', 1)
                    .select('asesoria.idAsesoria', 'Materias.materia', 'Maestro.nombre as m_nombre', 'Maestro.apellidopat as m_apellido', 'a_tutor.nombre as t_nombre', 'a_tutor.apellidopat as t_apellido');
            }
        }
        res.json({ success: true, chats });
    } catch (error) {
        console.error("Error obteniendo chats:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

// Obtener chats archivados (status = 3)
app.get('/api/chat/archived', authMiddleware, async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        
        let chats = [];
        if (role === 'tutor') {
            const tutor = await knex('Tutores').where(req.user.isMaestro ? { idmaestro: userId } : { idalumnos: userId }).first();
            if (tutor) {
                chats = await knex('asesoria')
                    .join('Tutorias', 'asesoria.idtutoria', 'Tutorias.idtutoria')
                    .join('Materias', 'Tutorias.idclases', 'Materias.idclases')
                    .join('Asesorados', 'asesoria.idasesorados', 'Asesorados.idasesorados')
                    .join('Alumnos as a_asesorado', 'Asesorados.idalumnos', 'a_asesorado.idalumnos')
                    .where('Tutorias.idtutor', tutor.idTutores)
                    .andWhere('asesoria.status', 3)
                    .select('asesoria.idAsesoria', 'Materias.materia', 'a_asesorado.nombre as a_nombre', 'a_asesorado.apellidopat as a_apellido');
            }
        } else if (role === 'asesorado') {
            const asesorado = await knex('Asesorados').where({ idalumnos: userId }).first();
            if (asesorado) {
                chats = await knex('asesoria')
                    .join('Tutorias', 'asesoria.idtutoria', 'Tutorias.idtutoria')
                    .join('Materias', 'Tutorias.idclases', 'Materias.idclases')
                    .join('Tutores', 'Tutorias.idtutor', 'Tutores.idTutores')
                    .leftJoin('Maestro', 'Tutores.idmaestro', 'Maestro.idmaestro')
                    .leftJoin('Alumnos as a_tutor', 'Tutores.idalumnos', 'a_tutor.idalumnos')
                    .leftJoin('CalificacionesTutor', 'asesoria.idAsesoria', 'CalificacionesTutor.idAsesoria')
                    .where('asesoria.idasesorados', asesorado.idasesorados)
                    .andWhere('asesoria.status', 3)
                    .select('asesoria.idAsesoria', 'Materias.materia', 'Maestro.nombre as m_nombre', 'Maestro.apellidopat as m_apellido', 'a_tutor.nombre as t_nombre', 'a_tutor.apellidopat as t_apellido', 'CalificacionesTutor.calificacion as mi_calificacion');
            }
        }
        res.json({ success: true, chats });
    } catch (error) {
        console.error("Error obteniendo chats archivados:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

// Obtener historial de mensajes de un chat
app.get('/api/chat/:idAsesoria/messages', authMiddleware, async (req, res) => {
    try {
        const { idAsesoria } = req.params;
        const role = req.user.role;
        
        // Marcar mensajes como leídos si no fueron enviados por este rol
        await knex('ChatMessages')
            .where({ idAsesoria: parseInt(idAsesoria) })
            .andWhere('senderRole', '!=', role)
            .update({ isRead: 1 });

        const messages = await knex('ChatMessages')
            .where({ idAsesoria: parseInt(idAsesoria) })
            .orderBy('timestamp', 'asc');
        
        res.json({ success: true, messages });
    } catch (error) {
        console.error("Error obteniendo historial de chat:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

// Obtener todos los mensajes no leídos del usuario
app.get('/api/chat/unread', authMiddleware, async (req, res) => {
    try {
        const role = req.user.role;
        const userId = req.user.id;
        
        // Para encontrar los mensajes no leídos necesitamos buscar en todas las asesorías donde el usuario participa
        let asesorias = [];
        if (role === 'tutor') {
            const tutor = await knex('Tutores').where(req.user.isMaestro ? { idmaestro: userId } : { idalumnos: userId }).first();
            if (tutor) {
                asesorias = await knex('asesoria')
                    .join('Tutorias', 'asesoria.idtutoria', 'Tutorias.idtutoria')
                    .where('Tutorias.idtutor', tutor.idTutores)
                    .andWhere('asesoria.status', 1)
                    .select('asesoria.idAsesoria');
            }
        } else if (role === 'asesorado') {
            const asesorado = await knex('Asesorados').where({ idalumnos: userId }).first();
            if (asesorado) {
                asesorias = await knex('asesoria')
                    .where('idasesorados', asesorado.idasesorados)
                    .andWhere('status', 1)
                    .select('idAsesoria');
            }
        }

        const ids = asesorias.map(a => a.idAsesoria);
        let unreadMessages = [];
        if (ids.length > 0) {
            unreadMessages = await knex('ChatMessages')
                .whereIn('idAsesoria', ids)
                .andWhere('senderRole', '!=', role)
                .andWhere('isRead', 0)
                .orderBy('timestamp', 'asc');
        }

        res.json({ success: true, messages: unreadMessages });
    } catch (error) {
        console.error("Error obteniendo mensajes no leídos:", error);
        res.status(500).json({ success: false, message: 'Error interno en el servidor' });
    }
});

app.get('/', (req, res) => {
    res.redirect('/index.html');
});

server.listen(PORT, () => {
    console.log(`Servidor iniciado exitosamente en http://localhost:${PORT}`);
});
