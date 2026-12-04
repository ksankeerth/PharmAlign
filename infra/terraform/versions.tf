terraform {
  required_version = ">= 1.6"

  # State lives in a private, versioned bucket so any machine can deploy. Create it once before `terraform init`.
  backend "gcs" {
    bucket = "pharmalign-sk-tfstate"
    prefix = "terraform/state"
  }

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region

  # The billing budget API is charged to a project, which the developer's own login does not have.
  user_project_override = true
  billing_project       = var.project_id
}
