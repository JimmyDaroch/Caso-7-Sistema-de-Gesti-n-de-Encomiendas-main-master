# Texto de actualización para el informe DOCX

El archivo DOCX original no se modifica automáticamente porque es un documento binario. Copiar estos textos en las secciones indicadas.

## Portada — primera página

Reemplazar:

```text
Evaluación II
```

Por:

```text
Evaluación III
```

## Sección 8 — Aspectos de calidad, aproximadamente página 26

Agregar al inicio de la sección:

```text
Los criterios de calidad descritos a continuación distinguen entre metas de diseño y resultados verificados. En la implementación local se verificaron validaciones, integridad de datos, control de estados, sesiones, auditoría y pruebas automatizadas. La disponibilidad del 99,5 %, las pruebas formales de usabilidad, las pruebas de carga y la recuperación ante desastres son objetivos de un despliegue productivo y no se presentan como resultados medidos en este prototipo.
```

Reemplazar la afirmación sobre notificaciones en segundo plano por:

```text
El registro de la encomienda y su notificación interna se procesan dentro de una transacción para mantener la trazabilidad y la consistencia de los datos. No existe actualmente una cola de procesamiento en segundo plano.
```

## Sección 9 — Aspectos de seguridad, aproximadamente página 28

Agregar al final:

```text
La implementación local funciona mediante HTTP y SQLite/WAL. HTTPS/TLS, PostgreSQL, respaldos automáticos, réplica y monitoreo son parte de la arquitectura productiva propuesta, pero no están implementados ni verificados en este repositorio. La autenticación sí utiliza contraseñas con hash, sesiones con token, expiración, revocación y control de roles.
```

## Sección 10.6 — Mensajes

Agregar:

```text
Cuando un canal externo no está configurado, el sistema no informa que el mensaje externo fue enviado. En su lugar, registra el canal como no configurado y genera una notificación interna en el portal del residente. El conserje puede utilizar la opción “Reenviar aviso interno”, que crea una nueva notificación y registra la acción en auditoría.
```

## Sección 11 — Conclusión, aproximadamente página 36

Reemplazar la conclusión por:

```text
El sistema implementa y verifica el flujo principal de recepción, consulta, edición de encomiendas pendientes, notificación interna, entrega a residente o tercero, control de estados, auditoría, autenticación y administración de residentes. Las pruebas automatizadas ejecutadas desde backend registran 30 casos aprobados y 0 fallidos, incluyendo paginación sobre 10.000 registros, verificación de salud, respaldo y recuperación automática desde una copia válida.

La solución local utiliza Node.js, Express, SQLite/WAL y un frontend HTML/CSS/JavaScript. La arquitectura productiva propuesta contempla HTTPS/TLS, PostgreSQL, respaldos, réplica y monitoreo, pero estas capacidades quedan declaradas como pendientes de implementación y validación. Del mismo modo, las integraciones externas de WhatsApp, correo y telefonía no están conectadas a proveedores reales.

El módulo de levantamiento incluido en el panel es demostrativo y utiliza información simulada mientras no se apliquen entrevistas o encuestas reales. Esta distinción permite presentar el alcance de forma técnicamente precisa y evita confundir objetivos de diseño con resultados medidos.
```
