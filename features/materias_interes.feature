Feature: Gestión de materias de interés 

  Background:
    Given que el servidor está en ejecución
    And los usuarios de prueba están registrados en sus respectivos roles

  Scenario: Un asesorado (alumno) actualiza o modifica sus materias de interés exitosamente
    Given que el asesorado con número de control "12345678" ha iniciado sesión
    When agrega la materia "Matemáticas Discretas" a sus intereses
    Then la respuesta de actualización debe ser exitosa
    And la materia "Matemáticas Discretas" debería aparecer en su perfil

  Scenario: Un asesorado elimina una materia de interés
    Given que el asesorado con número de control "12345678" tiene "Física" en sus materias de interés
    When elimina la materia "Física" de su perfil
    Then la respuesta de actualización debe ser exitosa
    And la materia "Física" ya no debería listarse en su perfil
