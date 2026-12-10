-- Isolamento (RLS com FORCE) nas tabelas novas: mesma regra de sempre.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['units','residents','vehicles','vehicle_residents','vehicle_alerts',
                           'visitor_authorizations','emergency_requests','gates','access_events','notifications']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY isolamento ON %I USING (sg_pode_ver(condominium_id)) WITH CHECK (sg_pode_ver(condominium_id))', t);
  END LOOP;
END $$;

-- Uma placa só pode estar ATIVA ou PENDENTE uma vez por condomínio.
CREATE UNIQUE INDEX vehicles_placa_unica_ativa ON vehicles (condominium_id, placa_hash)
  WHERE situacao IN ('ATIVO', 'PENDENTE');

-- Liberação sempre termina depois de começar.
ALTER TABLE visitor_authorizations ADD CONSTRAINT liberacao_periodo_valido CHECK (ate > de);
ALTER TABLE emergency_requests ADD CONSTRAINT emergencia_periodo_valido CHECK (ate > de);

-- Histórico de acessos: somente inserção. A única exceção é a limpeza por
-- retenção (12 meses, aprovada na Fase 1), e só quando a sessão declara isso
-- explicitamente — nem assim apaga um evento recente.
CREATE FUNCTION sg_acessos_somente_insercao() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND coalesce(current_setting('sg.retencao', true), '') = 'acessos-12-meses'
     AND OLD.ocorrido_em < now() - interval '12 months' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'A tabela % aceita apenas inserção.', TG_TABLE_NAME USING ERRCODE = '42501';
END
$$;

CREATE TRIGGER somente_insercao BEFORE UPDATE OR DELETE ON access_events
  FOR EACH ROW EXECUTE FUNCTION sg_acessos_somente_insercao();
CREATE TRIGGER somente_insercao_truncate BEFORE TRUNCATE ON access_events
  FOR EACH STATEMENT EXECUTE FUNCTION sg_somente_insercao();
