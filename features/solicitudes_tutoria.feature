Feature: Gestión de Solicitudes de Tutoría 

  Background:
    Given que el servidor está en ejecución
    And los usuarios de prueba están registrados en sus respectivos roles

  Scenario: Un asesorado manda una solicitud de tutoría a un tutor
    Given que el asesorado "12345678" quiere tomar una tutoría con el tutor "99999999"
    When envía una solicitud de tutoría al tutor "99999999" para la materia "Matemáticas Discretas"
    Then la solicitud se registra exitosamente con estado "Pendiente"

  Scenario: Un tutor confirma una solicitud de tutoría
    Given que el tutor "99999999" tiene una solicitud "Pendiente" del asesorado "12345678"
    When el tutor aprueba la solicitud
    Then el estado de la solicitud cambia a "Aprobada"
    And cuando el asesorado "12345678" revisa el status, la petición se muestra como "Aprobada"

  Scenario: Un tutor rechaza una solicitud de tutoría
    Given que el tutor "99999999" tiene una solicitud "Pendiente" del asesorado "12345678"
    When el tutor rechaza la solicitud
    Then el estado de la solicitud cambia a "Rechazada"
