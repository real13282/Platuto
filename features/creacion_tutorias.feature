Feature: Registro de tutores y materias impartidas 

  Background:
    Given que el servidor está en ejecución
    And los usuarios de prueba están registrados en sus respectivos roles

  Scenario: Un profesor se da de alta como tutor en el sistema
    Given que el maestro con número de control "99999999" no está dado de alta como tutor
    When solicita darse de alta como "tutor" en el sistema
    Then la respuesta de alta debe ser exitosa
    And su cuenta debe adquirir los permisos de tutor

  Scenario: Un tutor registra una nueva materia para impartir
    Given que el maestro con número de control "99999999" está registrado como tutor
    When registra que desea impartir tutorías de "Programación Avanzada"
    Then la respuesta de registro de materia debe ser exitosa
    And la materia "Programación Avanzada" se añade a sus tutorías ofrecidas
