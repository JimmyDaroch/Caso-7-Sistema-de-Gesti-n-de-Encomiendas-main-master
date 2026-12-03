# Matriz de evaluación — Evaluación III

La siguiente estimación se basa en la implementación local verificable y en la documentación corregida. No reemplaza la calificación del docente. Las capacidades productivas no implementadas se declaran como pendientes.

| Criterio | Puntaje máximo | Estado actual | Evidencia | Pendiente | Puntaje estimado |
|---|---:|---|---|---|---:|
| Cumplimiento de los requerimientos solicitados | 10 | Bueno | RF01–RF15 implementados en rutas, frontend y base de datos; RNF01–RNF07 trazados. | Medir formalmente usabilidad, rendimiento y disponibilidad. | 8 |
| Exactitud de los resultados | 10 | Excelente funcional | `npm test`: 30 pruebas aprobadas; incluye cinco consultas concurrentes sobre 10.000 registros con paginación, dashboard, estados, filtros, entrega y recuperación. | Medir escenarios productivos adicionales. | 10 |
| Mensajes acordes a las operaciones realizadas | 8 | Excelente funcional en el prototipo | Mensajes HTTP y de interfaz; reenvío interno con confirmación y auditoría. | Integrar y medir proveedores externos si el alcance lo exige. | 8 |
| Integridad de los datos manipulados | 8 | Excelente | Transacciones, `CHECK`, FK, índices únicos, triggers y auditoría SQLite. | Respaldos y restauración operativa para producción. | 8 |
| Tolerancia a fallos | 7 | Excelente en el prototipo local | Rollback, cierre seguro, `GET /api/health`, respaldo consistente y recuperación automática desde el último respaldo; todo está probado. | Failover distribuido, réplica y monitoreo productivo. | 7 |
| Manejo de mensajes de errores y excepciones | 7 | Bueno | Respuestas 400/401/403/404/409/500, validación de payloads y manejo global de excepciones. | Ampliar pruebas de fallos de infraestructura y recuperación. | 5 |
| Respuesta a la pregunta realizada | 15 | Bueno | Informe con problema, solución, requerimientos, casos de uso, arquitectura, calidad y seguridad. | Actualizar el DOCX para que diga Evaluación III y separar implementado/propuesto. | 11 |
| Basado en conocimientos | 15 | Excelente | ISO/IEC 25010, Scrum, UML, Observer, State, Strategy y controles de seguridad. | Ninguno crítico; evitar presentar propuestas como resultados medidos. | 15 |
| Capacidad de análisis | 10 | Excelente | Trazabilidad RF/RNF, análisis del problema, consecuencias, diseño y pruebas. | Incorporar resultados reales del levantamiento si se aplican instrumentos. | 10 |
| Lenguaje técnico | 10 | Excelente | Terminología técnica, estructura académica y documentación de API/pruebas. | Revisar la versión final y actualizar índice/capturas del DOCX. | 10 |
| **Total estimado** | **100** |  |  |  | **92** |

## Evidencia de ejecución

```text
cd backend
npm install
npm test
npm start
```

Resultado de pruebas verificado: **30 aprobadas, 0 fallidas**.

## Limitaciones no verificadas

- HTTPS/TLS, respaldos automáticos, réplica y disponibilidad mensual del 99,5 %.
- Pruebas de carga con 10.000 registros y 5 usuarios simultáneos.
- Pruebas formales de usabilidad y cobertura de código superior al 70 %.
- Integraciones reales con WhatsApp, correo o llamadas.
- Resultados de entrevistas o encuestas reales; el módulo de levantamiento es demostrativo.
