"""Names, lobes, colours and short notes for the atlas regions."""
LOBE_COLORS = {"frontal": "#8ea7dc", "parietal": "#c4cc6a", "temporal": "#d08ab8", "occipital": "#e0a66c",
               "limbic": "#74b9a8", "other": "#4a474f", "cerebellum": "#a49bc4", "brainstem": "#b2a48f"}
LOBE_NAMES = {"frontal": "Frontal lobe", "parietal": "Parietal lobe", "temporal": "Temporal lobe", "occipital": "Occipital lobe",
              "limbic": "Limbic (cingulate)", "other": "Midline cut", "cerebellum": "Cerebellum", "brainstem": "Brainstem"}
# key: (name, lobe, colour, note)
REGIONS = {
  "superior_frontal": ("Superior frontal gyrus", "frontal", "#a3b8e6", "Planning and working memory; its back part holds the supplementary motor area."),
  "middle_frontal": ("Middle frontal gyrus", "frontal", "#7d96cf", "Dorsolateral prefrontal cortex: attention and working memory."),
  "inferior_frontal": ("Inferior frontal gyrus", "frontal", "#a9bdea", "On the left side, Broca's area for producing speech."),
  "orbitofrontal": ("Orbitofrontal cortex", "frontal", "#6e86bd", "Reward, decisions and smell, on the underside of the frontal lobe."),
  "frontal_pole": ("Frontal pole", "frontal", "#bccbef", "The front tip of the brain; complex planning."),
  "precentral": ("Precentral gyrus", "frontal", "#6b84c4", "Primary motor cortex: starts voluntary movement."),
  "paracentral": ("Paracentral lobule", "frontal", "#93a9df", "Motor and touch areas for the leg and foot, on the inner surface."),
  "postcentral": ("Postcentral gyrus", "parietal", "#d7dd84", "Primary touch and body-sense cortex."),
  "superior_parietal": ("Superior parietal lobule", "parietal", "#b3bb55", "Spatial orientation and reaching."),
  "supramarginal": ("Supramarginal gyrus", "parietal", "#c9d071", "Speech sounds, touch and body awareness."),
  "angular": ("Angular gyrus", "parietal", "#a3ab48", "Reading, numbers and memory networks; often affected early in Alzheimer's disease."),
  "precuneus": ("Precuneus", "parietal", "#d3d97e", "Memory and self-related thought; its metabolism drops early in Alzheimer's disease."),
  "superior_temporal": ("Superior temporal gyrus", "temporal", "#dc9cc4", "Hearing, and on the left side Wernicke's area for understanding speech."),
  "middle_temporal": ("Middle temporal gyrus", "temporal", "#c27aab", "Word meaning and memory for facts."),
  "inferior_temporal": ("Inferior temporal gyrus", "temporal", "#d995c0", "Recognising objects."),
  "fusiform": ("Fusiform gyrus", "temporal", "#b96fa2", "Recognising faces and written words."),
  "parahippocampal": ("Parahippocampal gyrus", "temporal", "#e7b3d3", "Gateway to the hippocampus, with the entorhinal cortex; among the first areas affected in Alzheimer's disease."),
  "temporal_pole": ("Temporal pole", "temporal", "#e3a8cd", "Knowledge about people and things."),
  "lateral_occipital": ("Lateral occipital cortex", "occipital", "#e0a66c", "Seeing shapes and objects."),
  "cuneus": ("Cuneus", "occipital", "#ecbd8b", "Primary visual cortex above the calcarine sulcus."),
  "lingual": ("Lingual gyrus", "occipital", "#d29357", "Visual processing below the calcarine sulcus."),
  "cingulate": ("Cingulate gyrus", "limbic", "#74b9a8", "Emotion, attention and memory; the back part is affected early in Alzheimer's disease."),
  "medial_wall": ("Medial wall (cut through the corpus callosum)", "other", "#4a474f", "Where the two hemispheres join; not cortex."),
  "cerebellum": ("Cerebellum", "cerebellum", "#a49bc4", "Balance and coordination."),
  "brainstem": ("Brainstem", "brainstem", "#b2a48f", "Breathing, heart rate and the pathways between brain and body."),
  "hippocampus": ("Hippocampus", "temporal", "#f0c2dd", "Forms new memories; the first region affected in Alzheimer's disease. Deep inside the temporal lobe."),
}
# lobe used for the microwave staging (Saied et al. order of spread)
def stage_lobe(key):
    lobe = REGIONS[key][1]
    if key == "cingulate":
        return "frontal"   # coloured with the frontal group; see note in the data panel
    if lobe in ("frontal", "parietal", "temporal", "occipital"):
        return lobe
    return None
