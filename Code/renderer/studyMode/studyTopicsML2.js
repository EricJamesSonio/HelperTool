export const ML2_TOPICS = [
  {
    id: 'linear-algebra',
    name: 'Linear Algebra for ML',
    area: 'Math',
    short: 'Vectors, matrices, dot products and what they mean in models.',
    summary: 'Machine learning represents data as vectors and models as matrix operations. Understanding shapes and what a dot product measures explains most of the math in neural networks.',
    visuals: [
      { type: 'flow', cap: 'Matrix multiplication shapes', steps: [
        { t: 'A is m by n', s: 'm rows, n columns' },
        { t: 'B is n by p', s: 'inner sizes must match' },
        { t: 'A times B is m by p', s: 'each entry is a dot product' },
      ] },
      { type: 'layers', dir: 'none', cap: 'Ideas to know', layers: [
        { t: 'Dot product', s: 'sum of element-wise products, large when vectors point the same way' },
        { t: 'Cosine similarity', s: 'dot product divided by both lengths, compares direction only' },
        { t: 'Norms (L1, L2)', s: 'measure vector size, used in regularization' },
        { t: 'Eigenvectors, SVD', s: 'directions of most variance, basis of PCA' },
      ] },
    ],
    ideas: [
      'A dataset is a matrix with one row per example and one column per feature. A linear layer is y = Wx + b.',
      'Matrix multiplication is not commutative: AB is generally not BA.',
      'PCA finds the directions of largest variance, via eigenvectors of the covariance matrix or SVD, to reduce dimensions.',
      'Batching examples into one matrix lets GPUs compute many examples at once.',
      'Debugging tip: print tensor shapes at every step. Most deep learning bugs are shape bugs.',
    ],
    usedWhen: [
      'Reading papers, implementing models, debugging shape errors, understanding embeddings.',
    ],
    qa: [
      { q: 'What does a dot product tell you?', a: 'How aligned two vectors are. It is large and positive when they point the same way, zero when perpendicular, negative when opposed. Attention scores and similarity search both use it.' },
      { q: 'Why normalize vectors before comparing?', a: 'Without normalization, longer vectors dominate the dot product. Cosine similarity, or normalizing to unit length, compares direction only.' },
      { q: 'What is the intuition for PCA?', a: 'Rotate the data to new axes ordered by how much variance each captures, then keep only the first few axes to compress with little information loss.' },
    ],
    pitfalls: [
      'Mixing up row and column conventions.',
      'Broadcasting silently producing the wrong shape.',
    ],
  },
  {
    id: 'probability-stats',
    name: 'Probability and Statistics for ML',
    area: 'Math',
    short: 'Distributions, Bayes, expectation, variance and uncertainty.',
    summary: 'Machine learning is statistics at scale. Probability describes uncertainty, and statistics tells you how much to trust what the data shows.',
    visuals: [
      { type: 'flow', cap: 'Bayes theorem', steps: [
        { t: 'Prior', s: 'belief before data' },
        { t: 'Likelihood', s: 'how well data fits each hypothesis' },
        { t: 'Posterior', s: 'prior times likelihood, normalized' },
      ] },
      { type: 'layers', dir: 'none', cap: 'Concepts to know', layers: [
        { t: 'Expectation and variance', s: 'average outcome and spread around it' },
        { t: 'Normal distribution', s: 'bell curve, common because of the central limit theorem' },
        { t: 'Maximum likelihood', s: 'choose parameters that make the data most probable' },
        { t: 'Confidence interval and p-value', s: 'quantify uncertainty, often misread' },
      ] },
    ],
    ideas: [
      'Conditional probability P(A given B) is not P(B given A). Confusing them is the base rate fallacy.',
      'The central limit theorem says averages of many independent samples tend toward a normal distribution, which justifies many statistical tests.',
      'Training with cross-entropy loss is maximum likelihood estimation for classification. Mean squared error corresponds to Gaussian noise assumptions.',
      'A p-value is the probability of data at least this extreme if the null hypothesis were true. It is not the probability the hypothesis is true.',
      'Correlation is not causation. Randomized experiments (A/B tests) are the reliable way to measure causal effects.',
    ],
    usedWhen: [
      'Evaluating models, running experiments, interpreting results and reasoning about uncertainty.',
    ],
    qa: [
      { q: 'A test is 99 percent accurate and a disease affects 1 in 1000 people. You test positive. How likely are you sick?', a: 'Much lower than 99 percent. Out of 1000 people, about 1 is sick and tests positive, and about 10 healthy people also test positive, so the chance is roughly 1 in 11, about 9 percent. Base rates matter.' },
      { q: 'What is the difference between a confidence interval and a prediction?', a: 'A confidence interval describes uncertainty about a parameter such as a mean. A prediction interval describes where a new individual observation is likely to fall, and is wider.' },
      { q: 'Why are multiple comparisons a problem?', a: 'If you test many hypotheses, some will look significant by chance. Correct with methods such as Bonferroni or control the false discovery rate.' },
    ],
    pitfalls: [
      'Peeking at an A/B test and stopping when it looks significant.',
      'Reading a p-value as the chance that you are right.',
    ],
  },
  {
    id: 'linear-logistic-regression',
    name: 'Linear and Logistic Regression',
    area: 'Classic models',
    short: 'The baseline models you should try first.',
    summary: 'Linear regression predicts a number as a weighted sum of features. Logistic regression predicts a probability for a yes or no outcome by passing that sum through a sigmoid. Both are fast, interpretable and strong baselines.',
    visuals: [
      { type: 'compare', cap: 'Same linear core, different output', left: { title: 'Linear regression', items: ['y = w1 x1 + w2 x2 + b', 'Loss: mean squared error', 'Predicts a continuous value'] }, right: { title: 'Logistic regression', items: ['p = sigmoid(w1 x1 + w2 x2 + b)', 'Loss: log loss (cross-entropy)', 'Predicts a probability, threshold to get a class'] } },
    ],
    ideas: [
      'Regularization shrinks weights: L2 (ridge) keeps them small, L1 (lasso) pushes some to exactly zero, which selects features.',
      'Scale features before regularized or gradient-based fitting so one large feature does not dominate.',
      'The decision boundary of logistic regression is linear. Add polynomial or interaction features for curved boundaries.',
      'Coefficients are interpretable: in logistic regression, exp(w) is the odds ratio for a one-unit increase, holding the others fixed.',
      'Always build a simple baseline first. A complex model must beat it to justify itself.',
    ],
    usedWhen: [
      'Tabular data, need for explanations, small data, and as a baseline.',
    ],
    avoidWhen: [
      'Strongly nonlinear relationships with many interactions, unless you engineer features. Try tree ensembles.',
    ],
    qa: [
      { q: 'Why is it called regression if it classifies?', a: 'Logistic regression regresses the log-odds linearly on the features, then converts that to a probability. The classification comes from thresholding.' },
      { q: 'Ridge or lasso?', a: 'Ridge handles many correlated features and keeps them all with smaller weights. Lasso performs feature selection by zeroing weights. Elastic net mixes both.' },
      { q: 'What does R squared tell you?', a: 'The share of variance in the target explained by the model on that data. It always rises with more features on training data, so judge on held-out data.' },
    ],
    pitfalls: [
      'Ignoring multicollinearity, which makes coefficients unstable.',
      'Using accuracy on imbalanced data.',
    ],
  },
  {
    id: 'tree-ensembles',
    name: 'Decision Trees and Gradient Boosting',
    area: 'Classic models',
    short: 'Random forests, XGBoost-style boosting and why they win on tables.',
    summary: 'A decision tree splits data with a series of questions. Ensembles combine many trees: random forests average independent trees, and gradient boosting adds trees one at a time to fix the previous errors. On tabular data, boosted trees are often the strongest practical choice.',
    visuals: [
      { type: 'compare', cap: 'Two ways to combine trees', left: { title: 'Bagging: random forest', items: ['Train many deep trees on random samples and feature subsets', 'Average the predictions', 'Reduces variance, hard to overfit badly'] }, right: { title: 'Boosting: gradient boosting', items: ['Train trees sequentially', 'Each tree fits the errors of the ensemble so far', 'Reduces bias, needs tuning to avoid overfitting'] } },
      { type: 'flow', cap: 'Gradient boosting loop', steps: [
        { t: 'Start', s: 'simple prediction' },
        { t: 'Compute errors', s: 'residuals or gradients' },
        { t: 'Fit a small tree', s: 'to those errors' },
        { t: 'Add it', s: 'scaled by the learning rate' },
        { t: 'Repeat', s: 'many rounds' },
      ] },
    ],
    ideas: [
      'Trees need no feature scaling and handle mixed numeric and categorical features and nonlinear interactions.',
      'Popular boosting libraries: XGBoost, LightGBM and CatBoost (CatBoost handles categorical features natively).',
      'Key settings: number of trees, learning rate, tree depth, subsampling and regularization. Lower learning rate with more trees usually generalizes better. Use early stopping on a validation set.',
      'Feature importance helps explain models, but impurity-based importance can mislead. Permutation importance and SHAP are more reliable.',
      'Trees cannot extrapolate beyond the range of target values seen in training.',
    ],
    usedWhen: [
      'Structured, tabular data: churn, fraud, pricing, risk, ranking.',
    ],
    avoidWhen: [
      'Images, audio and text, where neural networks learn better features.',
    ],
    qa: [
      { q: 'Random forest or gradient boosting?', a: 'A random forest is a robust, low-tuning baseline. Gradient boosting usually reaches higher accuracy with careful tuning and early stopping.' },
      { q: 'Why do boosted trees overfit if you are careless?', a: 'Each round fits the remaining noise too, so many deep trees memorize the training set. Control with shallow trees, a small learning rate, subsampling and early stopping.' },
      { q: 'How are categorical features handled?', a: 'Common ways are one-hot encoding for few categories, target or ordinal encoding with care to avoid leakage, or using a library with native support.' },
    ],
    pitfalls: [
      'Target encoding computed on the full dataset, which leaks the label.',
      'Trusting default feature importance blindly.',
    ],
  },
  {
    id: 'data-cleaning-eda',
    name: 'Data Cleaning and Exploratory Analysis',
    area: 'Classic models',
    short: 'Understand and prepare data before modeling.',
    summary: 'Model quality is limited by data quality. Exploratory data analysis (EDA) means looking at the data before modeling to find errors, patterns and risks.',
    visuals: [
      { type: 'flow', cap: 'A practical sequence', steps: [
        { t: 'Inspect', s: 'shape, types, sample rows' },
        { t: 'Check quality', s: 'missing, duplicates, outliers' },
        { t: 'Explore', s: 'distributions, relationships, target balance' },
        { t: 'Clean and encode', s: 'fit on training data only' },
        { t: 'Split + baseline', s: 'before heavy modeling' },
      ] },
      { type: 'layers', dir: 'none', cap: 'Handling common problems', layers: [
        { t: 'Missing values', s: 'drop, impute (mean, median, model), or add a missing flag' },
        { t: 'Outliers', s: 'check if error or real, cap, transform or keep' },
        { t: 'Imbalanced classes', s: 'class weights, resampling, better metrics' },
        { t: 'Duplicates and inconsistent labels', s: 'dedupe, fix categories and units' },
      ] },
    ],
    ideas: [
      'Plot distributions and the target against features before modeling. Many issues are obvious in a chart.',
      'Why a value is missing can be informative. Missingness is sometimes a signal.',
      'Fit imputers, scalers and encoders on the training split only, then apply to validation and test, to avoid leakage.',
      'Check that train and production data look alike (same ranges, units and categories).',
      'Look at examples by hand, including label errors. A small manual audit often beats a model tweak.',
    ],
    usedWhen: [
      'The start of every ML project, and when a model behaves strangely.',
    ],
    qa: [
      { q: 'Mean, median or model-based imputation?', a: 'Median is robust to outliers and a good default for numbers. Model-based imputation can help when relationships are strong. Always add a missing indicator if missingness may carry meaning.' },
      { q: 'How do I handle class imbalance?', a: 'Use metrics such as precision, recall and PR-AUC, add class weights or resample the training data only, and tune the decision threshold. Never resample the test set.' },
      { q: 'How do I find label noise?', a: 'Inspect examples the model gets confidently wrong, use cross-validated predictions to flag suspicious labels, and review a random sample manually.' },
    ],
    pitfalls: [
      'Scaling or imputing before the train-test split.',
      'Dropping all rows with missing values without checking what is lost.',
    ],
  },
  {
    id: 'cnn',
    name: 'Convolutional Neural Networks',
    area: 'Deep learning',
    short: 'Filters, weight sharing, pooling and how images are processed.',
    summary: 'A convolutional network slides small learned filters across an image to detect local patterns such as edges, then combines them into larger shapes in deeper layers. Sharing the same filter everywhere makes the network efficient and translation-friendly.',
    visuals: [
      { type: 'flow', cap: 'A typical CNN', steps: [
        { t: 'Image', s: 'height x width x channels' },
        { t: 'Conv + ReLU', s: 'learned filters, feature maps' },
        { t: 'Pooling', s: 'shrink spatial size' },
        { t: 'Repeat', s: 'edges, then textures, then parts' },
        { t: 'Flatten / global pool', s: 'one vector' },
        { t: 'Dense + softmax', s: 'class probabilities' },
      ] },
      { type: 'layers', dir: 'none', cap: 'Output size of a convolution', layers: [
        { t: 'out = (W - K + 2P) / S + 1', s: 'W input size, K kernel size, P padding, S stride' },
        { t: 'Same padding, stride 1', s: 'keeps the spatial size' },
        { t: 'Stride 2', s: 'roughly halves the size' },
      ] },
    ],
    ideas: [
      'Weight sharing: one 3x3 filter has only 9 weights per input channel, regardless of image size, versus millions for a fully connected layer.',
      'The receptive field grows with depth, so deeper units see larger regions of the image.',
      'Residual connections (ResNet) make very deep networks trainable. Batch normalization stabilizes training.',
      'Transfer learning: start from a network pretrained on a large image dataset and fine-tune it on your smaller dataset.',
      'Data augmentation (flips, crops, color jitter) reduces overfitting. Vision transformers are now an alternative architecture and are also widely used.',
    ],
    usedWhen: [
      'Image classification, detection, segmentation and many signal tasks.',
    ],
    avoidWhen: [
      'Very small datasets with no pretrained model available. Consider classical features or heavy augmentation.',
    ],
    qa: [
      { q: 'Why use convolutions instead of dense layers on images?', a: 'Convolutions use far fewer parameters, exploit the fact that nearby pixels are related, and detect a pattern wherever it appears in the image.' },
      { q: 'What does pooling do?', a: 'It downsamples feature maps, reducing computation and giving some tolerance to small shifts. Strided convolutions can replace it.' },
      { q: 'When should I fine-tune vs train from scratch?', a: 'Fine-tune almost always, since pretrained features transfer well. Train from scratch only with lots of data or a domain very different from natural images.' },
    ],
    pitfalls: [
      'Not normalizing inputs the way the pretrained model expects.',
      'Augmenting the validation set.',
    ],
  },
  {
    id: 'hyperparameter-tuning',
    name: 'Hyperparameter Tuning',
    area: 'Practice',
    short: 'Search strategies and validating without fooling yourself.',
    summary: 'Hyperparameters are settings you choose before training, such as learning rate, tree depth or regularization strength. Tuning them systematically can matter as much as the model choice.',
    visuals: [
      { type: 'compare', cap: 'Search strategies', left: { title: 'Grid and random search', items: ['Grid tries every combination, cost explodes with more parameters', 'Random samples combinations and often finds good settings faster', 'Easy to parallelize'] }, right: { title: 'Smarter search', items: ['Bayesian optimization uses past trials to choose the next', 'Successive halving and Hyperband stop poor runs early', 'Tools: Optuna, Ray Tune, Keras Tuner'] } },
      { type: 'flow', cap: 'Honest tuning', steps: [
        { t: 'Train split', s: 'fit models' },
        { t: 'Validation or CV', s: 'compare settings' },
        { t: 'Pick best', s: 'refit if needed' },
        { t: 'Test once', s: 'report final number' },
      ] },
    ],
    ideas: [
      'Not all hyperparameters matter equally. For neural networks the learning rate is usually the most important one, so tune it first on a log scale.',
      'Search log-uniformly for scale-like values (learning rate, regularization) and uniformly for others.',
      'Use cross-validation when data is small. Use nested cross-validation when you also need an unbiased estimate of the whole tuning procedure.',
      'Fix random seeds and record every trial so results are reproducible.',
      'Stop when gains are smaller than the noise between runs. More tuning cannot fix bad data or leakage.',
    ],
    usedWhen: [
      'After you have a working baseline and trustworthy validation.',
    ],
    qa: [
      { q: 'Why is random search often better than grid search?', a: 'Usually only a few hyperparameters really matter. Grid wastes trials repeating the same values of the important ones, while random tries a new value of each every time.' },
      { q: 'Why not tune on the test set?', a: 'Each choice made from test results leaks information into the model, so the final score becomes optimistic. Keep the test set for one final evaluation.' },
      { q: 'What is early stopping?', a: 'Stop training when the validation metric stops improving. It acts as regularization and saves compute.' },
    ],
    pitfalls: [
      'Comparing runs with different seeds and calling the difference real.',
      'Tuning against a leaky validation set.',
    ],
  },
  {
    id: 'embeddings-vector-search',
    name: 'Embeddings and Vector Search',
    area: 'Practice',
    short: 'Turn data into vectors and find nearest neighbors fast.',
    summary: 'An embedding maps text, images or other items to a vector so that similar items are close together. Vector search finds the nearest vectors to a query, which powers semantic search, recommendations and retrieval for language models.',
    visuals: [
      { type: 'flow', cap: 'Semantic search', steps: [
        { t: 'Embed items', s: 'one vector per document or chunk' },
        { t: 'Index', s: 'vector index plus metadata' },
        { t: 'Embed query', s: 'same model' },
        { t: 'Nearest neighbors', s: 'by cosine or dot product' },
        { t: 'Return results', s: 'optionally rerank' },
      ] },
      { type: 'compare', cap: 'Exact vs approximate search', left: { title: 'Exact (brute force)', items: ['Compare the query with every vector', 'Perfect recall', 'Fine up to a modest number of vectors'] }, right: { title: 'Approximate (ANN)', items: ['Indexes such as HNSW or IVF skip most vectors', 'Much faster at scale, small recall loss', 'Tunable recall versus latency and memory'] } },
    ],
    ideas: [
      'Use the same embedding model for documents and queries, and keep the model version with the index. Changing models means re-embedding everything.',
      'Cosine similarity ignores length. With normalized vectors, dot product and cosine give the same ranking.',
      'Hybrid search (keyword plus vector) handles exact terms such as product codes that embeddings blur.',
      'Metadata filters, such as tenant or date, are essential and should be applied during or before the search.',
      'Evaluate with a labeled set of queries and measure recall at k, not just by eyeballing results.',
    ],
    usedWhen: [
      'Semantic search, recommendations, deduplication, clustering and retrieval-augmented generation.',
    ],
    avoidWhen: [
      'Exact lookups by ID or keyword, where a normal database index is better.',
    ],
    qa: [
      { q: 'What is HNSW?', a: 'Hierarchical Navigable Small World, a graph-based approximate index that greedily hops through layers of nearby vectors. It gives fast, high-recall queries at the cost of memory.' },
      { q: 'How do I choose an embedding model?', a: 'Test candidates on your own queries and documents, and compare quality, dimension, cost, latency and language and domain coverage. Public benchmarks are only a guide.' },
      { q: 'Do I need a dedicated vector database?', a: 'Not always. Many relational and search databases offer vector indexes. Choose a dedicated one when scale, filtering features or latency demand it.' },
    ],
    pitfalls: [
      'Mixing vectors from different models in one index.',
      'Chunks that are too large or too small for good matches.',
    ],
  },
  {
    id: 'lora-finetuning',
    name: 'Fine-tuning and LoRA',
    area: 'LLM systems',
    short: 'Adapt a pretrained model cheaply by training small adapters.',
    summary: 'Fine-tuning continues training a pretrained model on your data to change its behavior, style or skills. LoRA makes this cheap by freezing the original weights and training small low-rank matrices added to them.',
    visuals: [
      { type: 'flow', cap: 'LoRA on one weight matrix', steps: [
        { t: 'Frozen W', s: 'original weights, not updated' },
        { t: 'Trainable A and B', s: 'small matrices with rank r' },
        { t: 'Output', s: 'W x + B A x' },
        { t: 'After training', s: 'merge B A into W, or keep as a swappable adapter' },
      ] },
      { type: 'layers', dir: 'none', cap: 'Which technique to reach for', layers: [
        { t: 'Prompting', s: 'try first, cheapest and fastest to iterate' },
        { t: 'RAG', s: 'add private or changing knowledge at query time' },
        { t: 'LoRA / QLoRA fine-tuning', s: 'teach style, format or a narrow skill' },
        { t: 'Full fine-tuning or pretraining', s: 'rarely needed, very expensive' },
      ] },
    ],
    ideas: [
      'LoRA trains a tiny fraction of the parameters, so it needs far less memory and produces small adapter files you can swap per task.',
      'QLoRA keeps the frozen base model in 4-bit precision while training LoRA adapters in higher precision, allowing large models to be tuned on a single GPU.',
      'Data quality matters most: a few thousand clean, diverse, correctly formatted examples often beat a large noisy set.',
      'Supervised fine-tuning teaches by example. Preference methods (RLHF, DPO) teach the model to prefer better answers over worse ones.',
      'Fine-tuning can cause forgetting of general abilities, so evaluate on your target task and on general behavior.',
    ],
    usedWhen: [
      'You need a consistent output format, tone, domain jargon or a skill that prompting cannot reliably produce.',
    ],
    avoidWhen: [
      'The problem is missing or changing knowledge. Use retrieval instead, since fine-tuning is a poor way to inject facts.',
    ],
    qa: [
      { q: 'What does the rank r in LoRA control?', a: 'The capacity of the adapter. Higher rank can represent more change but uses more parameters and can overfit. Small values often work well in practice.' },
      { q: 'Fine-tuning or RAG?', a: 'RAG for knowledge that is private, large or changing, with citations. Fine-tuning for behavior, format and style. Many systems combine them.' },
      { q: 'How do I know fine-tuning helped?', a: 'Compare against the prompted base model on a held-out evaluation set built from real tasks, plus checks for regressions on general behavior.' },
    ],
    pitfalls: [
      'Training on data that contains test examples.',
      'Inconsistent formats between training prompts and production prompts.',
    ],
  },
  {
    id: 'llm-evaluation',
    name: 'Evaluating LLM Systems',
    area: 'LLM systems',
    short: 'Golden sets, rubric grading, LLM judges and regression tests.',
    summary: 'LLM outputs are open-ended, so evaluation needs deliberate design. A good evaluation setup tells you whether a change to the prompt, model or retrieval made things better or worse before users find out.',
    visuals: [
      { type: 'flow', cap: 'An evaluation loop', steps: [
        { t: 'Collect real cases', s: 'queries, edge cases, failures' },
        { t: 'Define success', s: 'rubric or expected answer' },
        { t: 'Run the system', s: 'on every change' },
        { t: 'Score', s: 'code checks, judge model, humans' },
        { t: 'Compare to baseline', s: 'gate releases on it' },
      ] },
      { type: 'layers', dir: 'none', cap: 'Ways to score, from cheapest to most reliable', layers: [
        { t: 'Programmatic checks', s: 'exact match, JSON schema, unit tests for code (pass@k)' },
        { t: 'LLM-as-judge', s: 'a model grades against a rubric, fast but biased' },
        { t: 'Human review', s: 'highest trust, slow, use for calibration and samples' },
        { t: 'Online metrics', s: 'user feedback, task success, A/B tests' },
      ] },
    ],
    ideas: [
      'Build the evaluation set from real usage and from past failures, and keep it versioned.',
      'LLM judges show biases such as favoring longer answers or the first answer shown. Randomize order, give clear rubrics and check agreement with human labels.',
      'Public benchmarks can be contaminated by training data and may not reflect your task.',
      'Evaluate components separately (retrieval quality, generation faithfulness, tool use) as well as end to end.',
      'Track cost, latency and safety alongside quality.',
    ],
    usedWhen: [
      'Before and after any change to prompts, models, retrieval or tools.',
    ],
    qa: [
      { q: 'How big should an evaluation set be?', a: 'Start with a few dozen well-chosen cases covering main flows and known failures, then grow it. Bigger is better for detecting small differences, but representativeness matters more than size.' },
      { q: 'Can I trust an LLM as a judge?', a: 'For ranking and screening, often, if you use a clear rubric, controlled prompts and validate against human judgments. For high-stakes decisions keep humans in the loop.' },
      { q: 'What is faithfulness in RAG evaluation?', a: 'Whether every claim in the answer is supported by the retrieved passages, as opposed to answer relevance, which is whether it addresses the question.' },
    ],
    pitfalls: [
      'Judging quality from a handful of cherry-picked examples.',
      'Changing prompt and model at once so the cause is unclear.',
    ],
  },
  {
    id: 'inference-optimization',
    name: 'LLM Inference Optimization',
    area: 'Production ML',
    short: 'Latency, throughput, quantization, batching and KV cache.',
    summary: 'Serving a large model well means balancing latency, throughput and cost. Generation has two phases with different bottlenecks, and most optimizations target one of them.',
    visuals: [
      { type: 'compare', cap: 'The two phases of generation', left: { title: 'Prefill', items: ['Processes the whole prompt in parallel', 'Compute-bound', 'Determines time to first token'] }, right: { title: 'Decode', items: ['Generates one token at a time', 'Memory-bandwidth-bound, reads the weights and KV cache each step', 'Determines tokens per second'] } },
      { type: 'layers', dir: 'none', cap: 'Common optimizations', layers: [
        { t: 'Quantization', s: 'INT8 or INT4 weights cut memory and bandwidth, small quality cost' },
        { t: 'Continuous batching', s: 'add and remove requests every step to keep the GPU busy' },
        { t: 'KV cache management', s: 'paged attention reduces memory waste' },
        { t: 'Speculative decoding', s: 'a small model drafts tokens, the large model verifies them in parallel' },
        { t: 'Efficient attention kernels', s: 'for example FlashAttention, less memory traffic' },
      ] },
    ],
    ideas: [
      'Metrics: time to first token (TTFT), inter-token latency, tokens per second and cost per request.',
      'Larger batches raise throughput but also raise per-request latency. Choose by your product need.',
      'Prompt caching reuses the computed prefix when many requests share a long system prompt.',
      'The KV cache grows with sequence length and batch size and often limits how many requests fit on a GPU.',
      'A smaller or distilled model that is good enough is the biggest saving of all.',
    ],
    usedWhen: [
      'Self-hosting models, or reducing cost and latency of an LLM feature.',
    ],
    avoidWhen: [
      'Optimizing before measuring quality. Aggressive quantization can hurt accuracy, so re-run your evaluation.',
    ],
    qa: [
      { q: 'Why is decoding memory-bound?', a: 'Each new token needs the full set of weights and the KV cache read from memory for relatively little arithmetic, so memory bandwidth, not compute, sets the speed.' },
      { q: 'What does quantization trade off?', a: 'Lower numeric precision shrinks memory and speeds up memory-bound decoding at the cost of some accuracy that grows as precision drops. Validate on your own tasks.' },
      { q: 'What is continuous batching?', a: 'Instead of waiting for a whole batch to finish, the server swaps finished requests out and new ones in at each generation step, so the GPU stays fully used.' },
    ],
    pitfalls: [
      'Reporting average latency and ignoring tail latency.',
      'Benchmarking with prompts unlike production traffic.',
    ],
  },
];