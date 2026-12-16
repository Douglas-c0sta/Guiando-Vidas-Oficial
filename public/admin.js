import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";

import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

import {
  getFirestore,
  collection,
  getDocs,
  doc,
  runTransaction,
  Timestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// FIREBASE

const firebaseConfig = {
  apiKey: "AIzaSyBZahI8RaMXuO6x2qpi1gBQkml6QNqxt_k",
  authDomain: "guiando-vidas.firebaseapp.com",
  projectId: "guiando-vidas",
  storageBucket: "guiando-vidas.firebasestorage.app",
  messagingSenderId: "1010811994229",
  appId: "1:1010811994229:web:ee6be12d019f746e68b83c",
  measurementId: "G-62DQVEZ5SX"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const ADMIN_UID = "dWHXi4zj9wWAfmpDk8WAfKdWtGs2";
const PRAZO = 24 * 60 * 60 * 1000;

// ELEMENTOS

const login = document.getElementById("login");
const painel = document.getElementById("painel");
const formLogin = document.getElementById("formLogin");
const lista = document.getElementById("lista");
const mensagem = document.getElementById("mensagem");
const botaoSair = document.getElementById("sair");

let versao = 0;

function informar(texto) {
  mensagem.textContent = texto;
}

function isAdmin() {
  return auth.currentUser?.uid === ADMIN_UID;
}

function normalizarNome(nome) {
  return String(nome || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

async function idPeloNome(nome) {
  const texto = new TextEncoder().encode(normalizarNome(nome));
  const hash = await crypto.subtle.digest("SHA-256", texto);

  return Array.from(new Uint8Array(hash))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

function dataFormatada(valor) {
  return valor?.toDate
    ? valor.toDate().toLocaleString("pt-BR")
    : "Não disponível";
}

function paragrafo(rotulo, valor) {
  const p = document.createElement("p");
  p.textContent = `${rotulo}: ${valor ?? ""}`;
  return p;
}

function botao(texto, classe = "") {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = texto;
  b.className = classe;
  return b;
}

// LOGIN

formLogin.addEventListener("submit", async event => {
  event.preventDefault();

  const email = document.getElementById("email").value.trim();
  const senha = document.getElementById("senha").value;
  const entrar = formLogin.querySelector("button");

  entrar.disabled = true;
  informar("Verificando acesso...");

  try {
    const resultado = await signInWithEmailAndPassword(
      auth, email, senha
    );

    if (resultado.user.uid !== ADMIN_UID) {
      await signOut(auth);
      informar("Conta sem permissão administrativa.");
      return;
    }

    formLogin.reset();
    informar("Login realizado!");

  } catch (erro) {
    console.error(erro);
    informar("Não foi possível entrar. Confira e-mail e senha.");
  } finally {
    entrar.disabled = false;
  }
});

onAuthStateChanged(auth, async usuario => {
  versao++;

  if (!usuario || usuario.uid !== ADMIN_UID) {
    login.style.display = "block";
    painel.style.display = "none";
    lista.replaceChildren();

    if (usuario) await signOut(auth);
    return;
  }

  login.style.display = "none";
  painel.style.display = "block";

  await carregarCadastros();
});

// APROVAÇÃO E MATRÍCULA

async function atualizarCadastro(documentoId, acao) {
  if (!isAdmin()) throw new Error("Acesso não autorizado.");

  const referencia = doc(db, "pre_cadastros", documentoId);
  const contadorRef = doc(db, "contadores", "matriculas");

  // Consulta inicial para descobrir o nome.
  // A transação fará novamente as verificações necessárias.
  const registros = await getDocs(collection(db, "pre_cadastros"));
  const registro = registros.docs.find(d => d.id === documentoId);

  if (!registro) throw new Error("Cadastro não encontrado.");

  const nome = registro.data().nome;
  const idPublico = await idPeloNome(nome);

  const publicoRef = doc(
    db, "carteirinhas_publicas", idPublico
  );

  await runTransaction(db, async transaction => {
    // Todas as leituras antes das escritas.
    const alunoSnap = await transaction.get(referencia);
    const contadorSnap = await transaction.get(contadorRef);
    const publicoSnap = await transaction.get(publicoRef);

    if (!alunoSnap.exists()) {
      throw new Error("Aluno não encontrado.");
    }

    const dados = alunoSnap.data();

    if (acao === "REJEITAR") {
      if (dados.status && dados.status !== "PENDENTE") {
        throw new Error("Cadastro já analisado.");
      }

      transaction.update(referencia, {
        status: "REJEITADO"
      });

      return;
    }

    if (acao === "APROVAR" &&
        dados.status &&
        dados.status !== "PENDENTE") {
      throw new Error("Cadastro já analisado.");
    }

    if (acao === "RENOVAR" &&
        dados.status !== "APROVADO") {
      throw new Error("Aluno não aprovado.");
    }

    if (normalizarNome(dados.nome) !== normalizarNome(nome)) {
      throw new Error("O nome foi alterado. Atualize o painel.");
    }

    if (publicoSnap.exists() &&
        publicoSnap.data().cadastroId !== documentoId) {
      throw new Error(
        "Já existe outro cadastro com esse nome completo. " +
        "É necessário diferenciá-los antes de liberar."
      );
    }

    let inscricao = dados.inscricao;

    if (!/^GV\d{5,}$/.test(inscricao || "")) {
      const ultimo = contadorSnap.exists()
        ? contadorSnap.data().ultimoNumero
        : 99;

      if (!Number.isSafeInteger(ultimo) || ultimo < 99) {
        throw new Error("Contador de matrículas inválido.");
      }

      const proximo = ultimo + 1;

      inscricao = "GV" + String(proximo).padStart(5, "0");

      transaction.set(contadorRef, {
        ultimoNumero: proximo
      });
    }

    const agora = Timestamp.now();
    const vencimento = Timestamp.fromMillis(
      agora.toMillis() + PRAZO
    );

    transaction.update(referencia, {
      status: "APROVADO",
      inscricao,
      liberadoAte: vencimento,
      downloadUtilizado: false,
      ultimaLiberacao: agora
    });

    transaction.set(publicoRef, {
      cadastroId: documentoId,
      nomeNormalizado: normalizarNome(dados.nome),
      inscricao,
      status: "APROVADO",
      liberadoAte: vencimento
    });
  });
}

// LISTAR CADASTROS

async function carregarCadastros() {
  if (!isAdmin()) return;

  const atual = ++versao;
  lista.replaceChildren();
  informar("Carregando cadastros...");

  try {
    const snapshot = await getDocs(
      collection(db, "pre_cadastros")
    );

    if (atual !== versao || !isAdmin()) return;

    const pendentes = [];
    const aprovados = [];

    snapshot.forEach(documento => {
      const status = documento.data().status;

      if (!status || status === "PENDENTE") {
        pendentes.push(documento);
      }

      if (status === "APROVADO") {
        aprovados.push(documento);
      }
    });

    const tituloPendentes = document.createElement("h2");
    tituloPendentes.textContent = "Aguardando aprovação";
    lista.appendChild(tituloPendentes);

    if (!pendentes.length) {
      lista.appendChild(
        paragrafo("Situação", "Nenhum cadastro pendente")
      );
    }

    for (const documento of pendentes) {
      const dados = documento.data();

      const card = document.createElement("div");
      card.className = "card";

      const titulo = document.createElement("h3");
      titulo.textContent = dados.nome || "Aluno sem nome";

      card.append(
        titulo,
        paragrafo("Idade", dados.idade),
        paragrafo("Responsável", dados.responsavel),
        paragrafo("Telefone", dados.telefone)
      );

      const aprovar = botao("Aprovar");
      const rejeitar = botao("Rejeitar", "rejeitar");

      async function executar(acao) {
        if (!confirm(`Confirma ${acao.toLowerCase()} este aluno?`)) {
          return;
        }

        aprovar.disabled = true;
        rejeitar.disabled = true;

        try {
          await atualizarCadastro(documento.id, acao);
          await carregarCadastros();
          informar("Cadastro atualizado com sucesso!");
        } catch (erro) {
          console.error(erro);
          informar(erro.message);
          aprovar.disabled = false;
          rejeitar.disabled = false;
        }
      }

      aprovar.addEventListener("click", () => executar("APROVAR"));
      rejeitar.addEventListener("click", () => executar("REJEITAR"));

      card.append(aprovar, rejeitar);
      lista.appendChild(card);
    }

    const tituloAprovados = document.createElement("h2");
    tituloAprovados.textContent = "Alunos aprovados";
    lista.appendChild(tituloAprovados);

    if (!aprovados.length) {
      lista.appendChild(
        paragrafo("Situação", "Nenhum aluno aprovado")
      );
    }

    for (const documento of aprovados) {
      const dados = documento.data();

      const card = document.createElement("div");
      card.className = "card";

      const titulo = document.createElement("h3");
      titulo.textContent = dados.nome || "Aluno sem nome";

      const valido =
        dados.liberadoAte?.toMillis &&
        dados.liberadoAte.toMillis() > Date.now();

      card.append(
        titulo,
        paragrafo("Matrícula", dados.inscricao || "Não atribuída"),
        paragrafo("Liberação até", dataFormatada(dados.liberadoAte)),
        paragrafo(
          "Situação",
          valido ? "Disponível" : "Expirada"
        )
      );

      const renovar = botao("Liberar por mais 24 horas");

      renovar.addEventListener("click", async () => {
        if (!confirm("Liberar por mais 24 horas?")) return;

        renovar.disabled = true;

        try {
          await atualizarCadastro(documento.id, "RENOVAR");
          await carregarCadastros();
          informar("Autorização renovada por 24 horas!");
        } catch (erro) {
          console.error(erro);
          informar(erro.message);
          renovar.disabled = false;
        }
      });

      card.appendChild(renovar);
      lista.appendChild(card);
    }

    informar(
      `${pendentes.length} pendente(s) e ${aprovados.length} aprovado(s).`
    );

  } catch (erro) {
    console.error(erro);
    informar("Erro ao carregar cadastros.");
  }
}

// SAIR

botaoSair.addEventListener("click", async () => {
  await signOut(auth);
  informar("Você saiu do painel.");
});