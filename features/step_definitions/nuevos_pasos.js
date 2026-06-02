const assert = require('assert');
const { Given, When, Then } = require('@cucumber/cucumber');
const path = require('path');

const knex = require('knex')({
    client: 'sqlite3',
    connection: { filename: path.join(__dirname, '..', '..', 'dev.sqlite3') },
    useNullAsDefault: true
});

let testState = {
    responseBody: null,
    statusCode: null,
    cookie: null,
    idtutoria: null,
    idAsesoria: null
};

// Función de apoyo para simular el login y capturar la cookie de sesión
async function loginUser(nocontrol, rol, clave) {
    const response = await fetch('http://127.0.0.1:3000/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nocontrol, password: clave, role: rol })
    });
    const setCookieHeader = response.headers.get('set-cookie');
    if (setCookieHeader) {
        testState.cookie = setCookieHeader.split(';')[0];
    }
}

// ==========================================
// Creación de Tutorías (Profesor)
// ==========================================
Given('que el maestro con número de control {string} no está dado de alta como tutor', async function (nocontrol) {
    const maestro = await knex('Maestro').where({ nocontrol }).first();
    if (maestro) {
        await knex('Tutores').where({ idmaestro: maestro.idmaestro }).del();
    }
});

When('solicita darse de alta como {string} en el sistema', async function (rol) {
    const formData = new FormData();
    formData.append('nocontrol', '99999999');
    formData.append('clave', '123456');
    formData.append('telefono', '5551234567');
    formData.append('grado_estudio', 'Doctorado');
    formData.append('materias', JSON.stringify(['MA101']));

    await knex('Materias').insert({ clave: 'MA101', materia: 'Prueba', semestre: 1, idlicenciaturas: 1 }).onConflict('clave').ignore();

    const response = await fetch('http://127.0.0.1:3000/api/register/tutor_maestro', {
        method: 'POST',
        body: formData
    });
    testState.statusCode = response.status;
    testState.responseBody = await response.json();
});

Then('la respuesta de alta debe ser exitosa', function () {
    assert.strictEqual(testState.responseBody.success, true);
});

Then('su cuenta debe adquirir los permisos de tutor', async function () {
    const maestro = await knex('Maestro').where({ nocontrol: '99999999' }).first();
    const tutor = await knex('Tutores').where({ idmaestro: maestro.idmaestro }).first();
    assert.ok(tutor, 'El tutor debería existir en la base de datos');
});

Given('que el maestro con número de control {string} está registrado como tutor', async function (nocontrol) {
    const maestro = await knex('Maestro').where({ nocontrol }).first();
    let tutor = await knex('Tutores').where({ idmaestro: maestro.idmaestro }).first();
    if (!tutor) {
        await knex('Tutores').insert({ idmaestro: maestro.idmaestro, materias: '' });
    }
    await loginUser(nocontrol, 'tutor', '123456');
});

When('registra que desea impartir tutorías de {string}', async function (materiaNombre) {
    await knex('Materias').insert({ clave: 'PROG1', materia: materiaNombre, semestre: 1, idlicenciaturas: 1 }).onConflict('clave').ignore();
    
    const response = await fetch('http://127.0.0.1:3000/api/me/tutor/materias', {
        method: 'PUT',
        headers: { 
            'Content-Type': 'application/json',
            'Cookie': testState.cookie
        },
        body: JSON.stringify({ materias: ['PROG1'] })
    });
    testState.statusCode = response.status;
    testState.responseBody = await response.json();
});

Then('la respuesta de registro de materia debe ser exitosa', function () {
    assert.strictEqual(testState.responseBody.success, true);
});

Then('la materia {string} se añade a sus tutorías ofrecidas', async function (materiaNombre) {
    const maestro = await knex('Maestro').where({ nocontrol: '99999999' }).first();
    const tutor = await knex('Tutores').where({ idmaestro: maestro.idmaestro }).first();
    assert.ok(tutor.materias.includes('PROG1'), 'La materia debería estar en las tutorías ofrecidas');
});

// ==========================================
// Materias de Interés (Asesorado)
// ==========================================
Given('que el asesorado con número de control {string} ha iniciado sesión', async function (nocontrol) {
    await loginUser(nocontrol, 'asesorado', '123456');
});

When('agrega la materia {string} a sus intereses', async function (materiaNombre) {
    await knex('Materias').insert({ clave: 'MAT202', materia: materiaNombre, semestre: 1, idlicenciaturas: 1 }).onConflict('clave').ignore();
    
    const response = await fetch('http://127.0.0.1:3000/api/me/asesorado/materias', {
        method: 'PUT',
        headers: { 
            'Content-Type': 'application/json',
            'Cookie': testState.cookie
        },
        body: JSON.stringify({ materias: ['MAT202'] })
    });
    testState.statusCode = response.status;
    testState.responseBody = await response.json();
});

Then('la respuesta de actualización debe ser exitosa', function () {
    assert.strictEqual(testState.responseBody.success, true);
});

Then('la materia {string} debería aparecer en su perfil', async function (materiaNombre) {
    const alumno = await knex('Alumnos').where({ nocontrol: '12345678' }).first();
    const asesorado = await knex('Asesorados').where({ idalumnos: alumno.idalumnos }).first();
    assert.ok(asesorado.materias.includes('MAT202'));
});

Given('que el asesorado con número de control {string} tiene {string} en sus materias de interés', async function (nocontrol, materiaNombre) {
    await loginUser(nocontrol, 'asesorado', '123456');
    const alumno = await knex('Alumnos').where({ nocontrol }).first();
    await knex('Asesorados').where({ idalumnos: alumno.idalumnos }).update({ materias: 'FIS101' });
});

When('elimina la materia {string} de su perfil', async function (materiaNombre) {
    const response = await fetch('http://127.0.0.1:3000/api/me/asesorado/materias', {
        method: 'PUT',
        headers: { 
            'Content-Type': 'application/json',
            'Cookie': testState.cookie
        },
        body: JSON.stringify({ materias: [] }) // array vacío para eliminar
    });
    testState.statusCode = response.status;
    testState.responseBody = await response.json();
});

Then('la materia {string} ya no debería listarse en su perfil', async function (materiaNombre) {
    const alumno = await knex('Alumnos').where({ nocontrol: '12345678' }).first();
    const asesorado = await knex('Asesorados').where({ idalumnos: alumno.idalumnos }).first();
    assert.ok(!asesorado.materias.includes('FIS101'));
});

// ==========================================
// Modificar Datos de Contacto (Tutor)
// ==========================================
Given('que el tutor con número de control {string} ha iniciado sesión', async function (nocontrol) {
    await loginUser(nocontrol, 'tutor', '123456');
});

When('actualiza su número telefónico de contacto a {string}', async function (nuevoTel) {
    const formData = new FormData();
    formData.append('telefono', nuevoTel);
    
    const response = await fetch('http://127.0.0.1:3000/api/me/perfil', {
        method: 'POST',
        headers: { 'Cookie': testState.cookie },
        body: formData
    });
    testState.statusCode = response.status;
    testState.responseBody = await response.json();
});

Then('la respuesta de actualización de contacto debe ser exitosa', function () {
    assert.strictEqual(testState.responseBody.success, true);
});

Then('los nuevos datos de contacto están visibles en su perfil', async function () {
    const response = await fetch('http://127.0.0.1:3000/api/me', {
        headers: { 'Cookie': testState.cookie }
    });
    const data = await response.json();
    assert.strictEqual(data.data.user.telefono, '5551234567');
});

// ==========================================
// Gestión de Solicitudes de Tutoría
// ==========================================
Given('que el asesorado {string} quiere tomar una tutoría con el tutor {string}', async function (noAsesorado, noTutor) {
    await loginUser(noAsesorado, 'asesorado', '123456');
    
    const maestro = await knex('Maestro').where({ nocontrol: noTutor }).first();
    const tutor = await knex('Tutores').where({ idmaestro: maestro.idmaestro }).first();
    await knex('Materias').insert({ clave: 'MAT99', materia: 'Matemáticas Discretas', semestre: 1, idlicenciaturas: 1 }).onConflict('clave').ignore();
    const materia = await knex('Materias').where({ clave: 'MAT99' }).first();
    
    let tutoria = await knex('Tutorias').where({ idtutor: tutor.idTutores, idclases: materia.idclases }).first();
    if (!tutoria) {
        const [id] = await knex('Tutorias').insert({ idtutor: tutor.idTutores, idclases: materia.idclases, fecha_hora: '2026-01-01T10:00:00.000Z' });
        testState.idtutoria = id;
    } else {
        testState.idtutoria = tutoria.idtutoria;
    }
});

When('envía una solicitud de tutoría al tutor {string} para la materia {string}', async function (noTutor, materiaNombre) {
    const response = await fetch(`http://127.0.0.1:3000/api/tutorias/${testState.idtutoria}/solicitar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Cookie': testState.cookie },
        body: JSON.stringify({ temas: 'Repaso general' })
    });
    testState.statusCode = response.status;
    testState.responseBody = await response.json();
});

Then('la solicitud se registra exitosamente con estado {string}', async function (estadoStr) {
    assert.strictEqual(testState.responseBody.success, true);
});

Given('que el tutor {string} tiene una solicitud {string} del asesorado {string}', async function (noTutor, estadoStr, noAsesorado) {
    await loginUser(noTutor, 'tutor', '123456');
    
    const maestro = await knex('Maestro').where({ nocontrol: noTutor }).first();
    const tutor = await knex('Tutores').where({ idmaestro: maestro.idmaestro }).first();
    
    const alumno = await knex('Alumnos').where({ nocontrol: noAsesorado }).first();
    const asesorado = await knex('Asesorados').where({ idalumnos: alumno.idalumnos }).first();
    
    const tutoria = await knex('Tutorias').where({ idtutor: tutor.idTutores }).first();
    
    let asesoria = await knex('asesoria').where({ idtutoria: tutoria.idtutoria, idasesorados: asesorado.idasesorados }).first();
    if (!asesoria) {
        // status 0 es pendiente
        const [id] = await knex('asesoria').insert({ idtutoria: tutoria.idtutoria, idasesorados: asesorado.idasesorados, status: 0 }); 
        testState.idAsesoria = id;
    } else {
        await knex('asesoria').where({ idAsesoria: asesoria.idAsesoria }).update({ status: 0 });
        testState.idAsesoria = asesoria.idAsesoria;
    }
});

When('el tutor aprueba la solicitud', async function () {
    const response = await fetch(`http://127.0.0.1:3000/api/asesorias/${testState.idAsesoria}/aceptar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Cookie': testState.cookie },
        body: JSON.stringify({ mensajeAIGenerado: 'Confirmada' })
    });
    testState.statusCode = response.status;
    testState.responseBody = await response.json();
});

Then('el estado de la solicitud cambia a {string}', async function (estadoEsp) {
    assert.strictEqual(testState.responseBody.success, true);
    
    const statusMap = { 'Aprobada': 1, 'Rechazada': 2 };
    const expected = statusMap[estadoEsp];
    
    const asesoria = await knex('asesoria').where({ idAsesoria: testState.idAsesoria }).first();
    assert.strictEqual(asesoria.status, expected);
});

Then('cuando el asesorado {string} revisa el status, la petición se muestra como {string}', async function (noAsesorado, estadoEsp) {
    await loginUser(noAsesorado, 'asesorado', '123456');
    const response = await fetch('http://127.0.0.1:3000/api/asesorado/solicitudes', {
        headers: { 'Cookie': testState.cookie }
    });
    const body = await response.json();
    assert.strictEqual(body.success, true);
    
    const asesoria = body.data.find(a => a.idAsesoria === testState.idAsesoria);
    assert.ok(asesoria, 'La asesoría no se encontró en la lista');
    
    const statusMap = { 'Aprobada': 1, 'Rechazada': 2 };
    assert.strictEqual(asesoria.status, statusMap[estadoEsp]);
});

When('el tutor rechaza la solicitud', async function () {
    const response = await fetch(`http://127.0.0.1:3000/api/asesorias/${testState.idAsesoria}/rechazar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Cookie': testState.cookie },
        body: JSON.stringify({ mensajeAIGenerado: 'Rechazada' })
    });
    testState.statusCode = response.status;
    testState.responseBody = await response.json();
});
