# 0096 — Bitácora de decisiones de interpretación

La bitácora guarda las decisiones que el intérprete registra explícitamente, junto con su justificación y evidencia. Las entradas pertenecen al pozo y viven en el campo opcional `Interpretation.decisionJournal` de los proyectos v6 y v7. Pasan por el historial y autoguardado habituales. Los snapshots conservan su copia histórica. Restaurar un snapshot conserva la bitácora activa para que sigan disponibles las decisiones posteriores.

La referencia a una zona o snapshot guarda su identificador y nombre en el momento del registro. El intervalo se guarda en metros MD. El motivo y el impacto son texto del intérprete. El informe incluye las entradas que se hayan marcado. El motor de cálculo no consume este campo.
