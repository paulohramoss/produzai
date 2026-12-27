// Texto da política de privacidade. Sem Firebase nem estado: também é servido na
// página pública /privacidade, que lojas e parceiros (Garmin, Strava) exigem.

import { T, C } from '../data';

export function PrivacyPolicyText() {
  const h2: React.CSSProperties = {
    fontSize: T.text.md,
    fontWeight: T.weight.bold,
    color: C.text,
    marginTop: 20,
    marginBottom: 6,
  };
  const p: React.CSSProperties = { marginBottom: 10 };

  return (
    <div>
      <div style={{ fontSize: T.text.sm, color: C.muted, marginBottom: 16 }}>
        Última atualização: dezembro de 2026 · Versão 1.1
      </div>

      <p style={p}>
        <strong style={{ color: C.text }}>Controlador de dados:</strong> The
        Rise Plan, CNPJ 59.254.122/0001-37, com sede em São Paulo - SP.
        Encarregado de Dados (DPO):{' '}
        <span style={{ color: C.orange }}>riseplan@gmail.com</span>
      </p>

      <h2 style={h2}>1. Dados coletados</h2>
      <p style={p}>
        Coletamos os seguintes dados pessoais, incluindo dados sensíveis de
        saúde (art. 5º, II da LGPD):
      </p>
      <ul style={{ paddingLeft: 18, marginBottom: 10 }}>
        <li>
          <strong style={{ color: C.text }}>Cadastrais:</strong> nome, e-mail,
          foto de perfil
        </li>
        <li>
          <strong style={{ color: C.text }}>Saúde e biometria:</strong> peso,
          fotos de progresso físico, treinos realizados (distância, calorias,
          tempo), observações e dor relatada nos treinos, plano alimentar,
          macronutrientes consumidos
        </li>
        <li>
          <strong style={{ color: C.text }}>Ciclo menstrual (opcional):</strong>{' '}
          datas de início da menstruação e duração do ciclo — coletadas apenas se
          você ligar o acompanhamento no Perfil, e apagadas ao desligá-lo
        </li>
        <li>
          <strong style={{ color: C.text }}>Relógio Garmin (opcional):</strong>{' '}
          sono, frequência cardíaca, variabilidade (HRV), estresse, energia,
          passos, VO₂ máx e atividades — lidos apenas se você vincular a conta
          no Perfil. A chave de acesso fica cifrada no servidor; desvincular
          apaga a chave e as métricas
        </li>
        <li>
          <strong style={{ color: C.text }}>Strava (opcional):</strong>{' '}
          suas atividades recentes, lidas do Strava só para mostrar a você. Não
          são gravadas, não vão para o Coach de IA nem aparecem para outras
          pessoas. Guardamos apenas a autorização, cifrada, até você desconectar
        </li>
        <li>
          <strong style={{ color: C.text }}>Comportamentais:</strong> hábitos
          diários, metas de foco, humor e energia (escala 1-5), anotações de
          gratidão e reflexão
        </li>
        <li>
          <strong style={{ color: C.text }}>Uso da plataforma:</strong>{' '}
          projetos, livros, hidratação, histórico de conversas com o Coach
        </li>
      </ul>

      <h2 style={h2}>2. Finalidade e base legal</h2>
      <p style={p}>
        Os dados são tratados{' '}
        <strong style={{ color: C.text }}>exclusivamente</strong> para prestação
        do serviço de coaching personalizado de saúde, performance e
        desenvolvimento pessoal.
      </p>
      <p style={p}>
        Base legal: <strong style={{ color: C.text }}>consentimento</strong> do
        titular (art. 7º, I e art. 11, I da Lei 13.709/2018 — LGPD), obtido de
        forma livre, específica, informada e inequívoca no momento do cadastro.
      </p>
      <p style={p}>
        Não tratamos seus dados para publicidade, perfilamento externo ou tomada
        de decisão automatizada com efeitos jurídicos.
      </p>

      <h2 style={h2}>3. Compartilhamento</h2>
      <p style={p}>
        Seus dados <strong style={{ color: C.text }}>não são vendidos</strong>.
        São compartilhados apenas com:
      </p>
      <ul style={{ paddingLeft: 18, marginBottom: 10 }}>
        <li>
          <strong style={{ color: C.text }}>Anthropic Inc.</strong> —
          processamento de IA (respostas do Coach). Sujeito à política de
          privacidade da Anthropic.
        </li>
        <li>
          <strong style={{ color: C.text }}>Google LLC (Firebase)</strong> —
          armazenamento de dados e autenticação. Sujeito à política do Google
          Cloud.
        </li>
        <li>
          <strong style={{ color: C.text }}>Vercel Inc.</strong> — hospedagem do
          app e dos servidores que processam as requisições, e estatísticas de
          acesso.
        </li>
        <li>
          <strong style={{ color: C.text }}>Asaas</strong> — cobrança da
          assinatura. Recebe nome, e-mail, CPF ou CNPJ e telefone (se informado)
          de quem assina.
        </li>
      </ul>
      <p style={p}>
        Todos os operadores estão contratualmente obrigados a proteger seus
        dados.
      </p>
      <p style={p}>
        Se você gerar um{' '}
        <strong style={{ color: C.text }}>link para o treinador</strong> no
        Perfil, um resumo dos seus últimos 14 dias (treinos, observações e dor,
        prontidão, hidratação e adesão à dieta) fica acessível a qualquer pessoa
        que tenha o endereço, sem senha. O compartilhamento parte só de você e
        pode ser revogado a qualquer momento — dados do ciclo menstrual nunca
        entram nesse resumo.
      </p>

      <h2 style={h2}>4. Retenção</h2>
      <p style={p}>
        Os dados ficam armazenados enquanto a conta estiver ativa. Após a
        exclusão da conta, todos os dados são eliminados permanentemente dos
        servidores. Backups do Firebase podem reter cópias por até 30 dias
        adicionais.
      </p>

      <h2 style={h2}>5. Seus direitos (art. 18 da LGPD)</h2>
      <ul style={{ paddingLeft: 18, marginBottom: 10 }}>
        <li>
          <strong style={{ color: C.text }}>Acesso:</strong> solicite um resumo
          dos dados que guardamos
        </li>
        <li>
          <strong style={{ color: C.text }}>Correção:</strong> edite seu perfil
          diretamente no app
        </li>
        <li>
          <strong style={{ color: C.text }}>Portabilidade:</strong> exporte
          todos os seus dados via "Exportar CSV" no Coach
        </li>
        <li>
          <strong style={{ color: C.text }}>Eliminação:</strong> exclua sua
          conta e todos os dados em Perfil → "Excluir minha conta"
        </li>
        <li>
          <strong style={{ color: C.text }}>Revogação do consentimento:</strong>{' '}
          exclua sua conta a qualquer momento, sem prejuízo
        </li>
        <li>
          <strong style={{ color: C.text }}>Reclamação:</strong> você pode
          reclamar à ANPD (gov.br/anpd)
        </li>
      </ul>

      <h2 style={h2}>6. Segurança</h2>
      <p style={p}>
        Dados em trânsito são protegidos por TLS/HTTPS. No repouso, utilizamos a
        infraestrutura de segurança do Firebase (Google). Chaves de API e
        credenciais são mantidas no servidor, nunca expostas ao navegador.
      </p>

      <h2 style={h2}>7. Contato</h2>
      <p style={p}>
        Para exercer seus direitos ou esclarecer dúvidas, entre em contato com
        nosso DPO:
        <span style={{ color: C.orange }}> privacidade@therisepln.com.br</span>
      </p>
    </div>
  );
}
