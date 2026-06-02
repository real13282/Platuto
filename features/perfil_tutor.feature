Feature: Modificar datos de contacto

  Background:
    Given que el servidor está en ejecución
    And los usuarios de prueba están registrados en sus respectivos roles

  Scenario: Un tutor actualiza su número de teléfono de contacto
    Given que el tutor con número de control "12345678" ha iniciado sesión
    When actualiza su número telefónico de contacto a "5551234567"
    Then la respuesta de actualización de contacto debe ser exitosa
    And los nuevos datos de contacto están visibles en su perfil
