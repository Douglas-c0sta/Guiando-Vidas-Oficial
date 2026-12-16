import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";

import {
  getFirestore,
  collection,
  addDoc,
  doc,
  getDoc,
  serverTimestamp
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
const db = getFirestore(app);

// EMAILJS

const EMAILJS_PUBLIC_KEY = "WN2ktGPak3G8IfXQx";
const EMAILJS_SERVICE_ID = "service_9lewbvr";
const EMAILJS_TEMPLATE_ID = "template_zljebrt";

if (window.emailjs) {
  window.emailjs.init(EMAILJS_PUBLIC_KEY);
}

// FUNÇÕES AUXILIARES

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

function esconderCarteirinha() {
  document.getElementById("carteirinhaAluno").style.display = "none";
  document.getElementById("baixarCarteirinha").style.display = "none";
}

// PRÉ-CADASTRO

window.enviarWhats = async function(event, tipo) {
  event.preventDefault();

  if (tipo !== "pre") return;

  const nome = document.getElementById("nome_pre").value.trim();
  const idade = document.getElementById("idade_pre").value;
  const responsavel = document.getElementById("resp_pre").value.trim();
  const telefone = document.getElementById("tel_pre").value.trim();

  try {
    await addDoc(collection(db, "pre_cadastros"), {
      nome,
      idade,
      responsavel,
      telefone,
      tipo: "Aula Experimental",
      status: "PENDENTE",
      data: serverTimestamp()
    });

  } catch (erro) {
    console.error("Erro no pré-cadastro:", erro);
    alert("Não foi possível salvar o pré-cadastro.");
    return;
  }

  // O cadastro já está salvo.
  // Uma falha no e-mail não desfaz a inscrição.

  let emailEnviado = false;

  if (window.emailjs) {
    try {
      await window.emailjs.send(
        EMAILJS_SERVICE_ID,
        EMAILJS_TEMPLATE_ID,
        {
          nome,
          idade,
          responsavel,
          telefone,
          endereco: "-",
          tipo: "Pré-cadastro Aula Experimental"
        }
      );

      emailEnviado = true;

    } catch (erro) {
      console.error("Erro no EmailJS:", erro);
    }
  }

  alert(
    emailEnviado
      ? "Pré-cadastro enviado com sucesso!"
      : "Pré-cadastro salvo! A notificação por e-mail não foi enviada."
  );

  document.getElementById("nome_pre").value = "";
  document.getElementById("idade_pre").value = "";
  document.getElementById("resp_pre").value = "";
  document.getElementById("tel_pre").value = "";
};

// CARTEIRINHA

const formCarteirinha = document.getElementById("formCarteirinha");
const botaoBaixar = document.getElementById("baixarCarteirinha");

let autorizacaoAtual = null;

esconderCarteirinha();

async function verificarAutorizacao(nome) {
  const id = await idPeloNome(nome);

  const referencia = doc(
    db,
    "carteirinhas_publicas",
    id
  );

  const snapshot = await getDoc(referencia);

  if (!snapshot.exists()) {
    throw new Error(
      "Aluno não encontrado ou ainda não aprovado."
    );
  }

  const dados = snapshot.data();

  if (
    dados.nomeNormalizado !== normalizarNome(nome) ||
    dados.status !== "APROVADO"
  ) {
    throw new Error("Carteirinha não autorizada.");
  }

  if (
    !dados.liberadoAte?.toMillis ||
    dados.liberadoAte.toMillis() <= Date.now()
  ) {
    throw new Error(
      "O prazo de 24 horas terminou. Solicite nova liberação."
    );
  }

  return dados;
}

formCarteirinha.addEventListener("submit", async event => {
  event.preventDefault();

  esconderCarteirinha();
  autorizacaoAtual = null;

  const nome = document.getElementById("nome").value.trim();
  const idade = document.getElementById("idade").value;
  const responsavel = document.getElementById("resp").value.trim();
  const telefone = document.getElementById("tel").value.trim();
  const endereco = document.getElementById("end").value.trim();

  try {
    const autorizacao = await verificarAutorizacao(nome);

    document.getElementById("numCarteira").textContent =
      autorizacao.inscricao;

    document.getElementById("cardNome").textContent = nome;
    document.getElementById("cardIdade").textContent = idade;
    document.getElementById("cardResp").textContent = responsavel;

    const cardTel = document.getElementById("cardTel");
    cardTel.textContent = telefone;
    cardTel.parentElement.style.display =
      telefone ? "block" : "none";

    const cardEnd = document.getElementById("cardEnd");
    const linhaEndereco = document.getElementById("linhaEndereco");

    if (cardEnd && linhaEndereco) {
      cardEnd.textContent = endereco;
      linhaEndereco.style.display =
        endereco ? "block" : "none";
    }

    autorizacaoAtual = {
      nome,
      vencimento: autorizacao.liberadoAte.toMillis()
    };

    document.getElementById("carteirinhaAluno").style.display =
      "block";

    botaoBaixar.style.display = "block";

    alert("Carteirinha liberada! Você já pode baixar.");

  } catch (erro) {
    console.error(erro);
    alert(erro.message || "Erro ao consultar a carteirinha.");
  }
});

// DOWNLOAD

botaoBaixar.addEventListener("click", async event => {
  event.preventDefault();

  if (!autorizacaoAtual) {
    alert("Consulte a carteirinha primeiro.");
    return;
  }

  botaoBaixar.disabled = true;

  try {
    // Consulta novamente o Firebase antes de cada download.
    await verificarAutorizacao(autorizacaoAtual.nome);

    if (typeof window.html2canvas !== "function") {
      throw new Error("Ferramenta de download indisponível.");
    }

    const card = document.getElementById("carteirinhaAluno");

    const canvas = await window.html2canvas(card, {
      backgroundColor: "#0f0f0f",
      useCORS: true,
      scale: 2
    });

    // Confere novamente o prazo antes de entregar o arquivo.
    await verificarAutorizacao(autorizacaoAtual.nome);

    const link = document.createElement("a");
    link.download = "carteirinha-guiando-vidas.png";
    link.href = canvas.toDataURL("image/png");

    document.body.appendChild(link);
    link.click();
    link.remove();

  } catch (erro) {
    console.error(erro);
    esconderCarteirinha();
    autorizacaoAtual = null;

    alert(
      erro.message ||
      "Não foi possível baixar a carteirinha."
    );

  } finally {
    botaoBaixar.disabled = false;
  }
});

// GALERIA

window.abrir = function(imagem) {
  const lightbox = document.getElementById("lightbox");
  const imgGrande = document.getElementById("imgGrande");

  if (!lightbox || !imgGrande || !imagem) return;

  imgGrande.src = imagem.src;
  imgGrande.alt = imagem.alt || "Imagem da galeria";

  lightbox.style.display = "flex";
};

window.fechar = function() {
  const lightbox = document.getElementById("lightbox");

  if (lightbox) {
    lightbox.style.display = "none";
  }
};

const lightbox = document.getElementById("lightbox");

if (lightbox) {
  lightbox.addEventListener("click", event => {
    if (event.target.id === "lightbox") {
      window.fechar();
    }
  });
}
