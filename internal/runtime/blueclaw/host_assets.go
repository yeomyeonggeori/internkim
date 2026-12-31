package blueclaw

import (
	"path"

	"github.com/yeomyeonggeori/internkim/internal/modelladder"
)

type HostAsset struct {
	Name       string
	Purpose    string
	Repository string
	Revision   string
	FileName   string
	URL        string
	SHA256     string
	SizeBytes  int64
}

const HostAssetPurposeSpeech = "speech"

const HostVersionsKept = 3

const (
	speechModelRepository = "audio-cpp/audio.cpp-gguf"
	speechModelRevision   = "6cfb9fb92f11caa4c99665eff95f9ed44daad818"

	SpeechSynthesisModelID   = "supertonic-3"
	SpeechRecognitionModelID = "cohere-transcribe-2-nano"
)

func HostAssets() []HostAsset {
	return []HostAsset{
		huggingFaceAsset(SpeechSynthesisModelID, HostAssetPurposeSpeech, speechModelRepository, speechModelRevision,
			"Supertonic-3-GGUF/supertonic-3-f16.gguf",
			"7a44c47d1f387e4fb163e2eed9615b58470c77e26ac8b2b1a6be49dfb8670899", 312785732),
		huggingFaceAsset(SpeechRecognitionModelID, HostAssetPurposeSpeech, speechModelRepository, speechModelRevision,
			"Cohere-Transcribe-2-GGUF/cohere-transcribe-2.0-nano-q8_0.gguf",
			"c2df7d2113cb12d230e04153ffc3610284f69d5eeb7b7f9735492ce5ef039fbe", 544394400),
	}
}

func WordsModelAsset() HostAsset {
	return huggingFaceAsset(modelladder.WordsModel, "words", "litert-community/gemma-4-E2B-it-litert-lm", "c6a1202a829ddd234650c1adaebfa7215c935c8b",
		"gemma-4-E2B-it.litertlm",
		"3bbd6af6e175fec302cf1a0ebbbf13a0dd15a446215e20abec980042d9f27415", 2481831936)
}

func HostAssetsFor(purpose string) []HostAsset {
	assets := []HostAsset{}
	for _, asset := range HostAssets() {
		if asset.Purpose == purpose {
			assets = append(assets, asset)
		}
	}
	return assets
}

func huggingFaceAsset(name string, purpose string, repository string, revision string, pathInRepository string, checksum string, sizeBytes int64) HostAsset {
	return HostAsset{
		Name:       name,
		Purpose:    purpose,
		Repository: repository,
		Revision:   revision,
		FileName:   path.Base(pathInRepository),
		URL:        "https://huggingface.co/" + repository + "/resolve/" + revision + "/" + pathInRepository,
		SHA256:     checksum,
		SizeBytes:  sizeBytes,
	}
}

type SpeechServerModel struct {
	ID           string
	Family       string
	Task         string
	AssetName    string
	DefaultVoice string
}

func SpeechServerModels() []SpeechServerModel {
	return []SpeechServerModel{
		{ID: SpeechSynthesisModelID, Family: "supertonic", Task: "tts", AssetName: SpeechSynthesisModelID, DefaultVoice: "M2"},
		{ID: SpeechRecognitionModelID, Family: "cohere_asr2", Task: "asr", AssetName: SpeechRecognitionModelID},
	}
}
